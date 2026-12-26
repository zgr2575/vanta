import { execFile } from 'node:child_process'
import { extname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createCanvas, type Canvas, type Image, type ImageData } from '@napi-rs/canvas'
import { ffmpeg } from './ffmpeg.js'
import { timeline } from './timeline.js'
import type { Picture, Project, Track } from './types.js'

interface Clip {
  layer: Picture
  start: number
  end: number
}

export function activeClips(project: Project, first: number, limit: number) {
  const result: Clip[] = []
  for (const { layer, start, end } of timeline(project.layers, 0, project.duration)) {
    if (layer.type === 'video' && start < limit && end > first) result.push({ layer, start, end })
  }
  return result
}

// FFmpeg's native VP9 decoder discards WebM's separate alpha stream. Only
// override it for tagged VP9, as a WebM file may also contain VP8 or AV1.
async function decoder(file: string) {
  if (extname(file).toLowerCase() !== '.webm') return []
  try {
    const { stdout } = await promisify(execFile)('ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'file', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name:stream_tags=alpha_mode', '-of', 'default=nw=1', file,
    ], { windowsHide: true })
    if (/codec_name=vp9/i.test(stdout) && /tag:alpha_mode=1/i.test(stdout)) return ['-c:v', 'libvpx-vp9']
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return []
}

// PAM carries the post-rotation dimensions without temporary files or PNG compression.
async function* decode(file: string, seek: number, count: number, fps: number) {
  const codec = await decoder(file)
  const { child, done } = ffmpeg([
    ...codec, '-threads', '2', '-filter_threads', '2', '-protocol_whitelist', 'file',
    '-ss', String(seek), '-noaccurate_seek', '-i', file, '-map', '0:v:0',
    '-vf', `tpad=stop_mode=clone:stop=-1,fps=${fps}:start_time=0:round=up`,
    '-frames:v', String(count), '-pix_fmt', 'rgba', '-c:v', 'pam', '-threads:v', '1',
    '-f', 'image2pipe', 'pipe:1',
  ])
  let canvas: Canvas | undefined
  let pixels: ImageData | undefined
  let header = ''
  let read = -1
  try {
    for await (const chunk of child.stdout) {
      let offset = 0
      while (offset < chunk.length) {
        if (read === -1) {
          header += String.fromCharCode(chunk[offset++])
          if (header.length > 256) throw new Error('Invalid FFmpeg frame header')
          if (!header.endsWith('ENDHDR\n')) continue
          const dimensions = /^P7\nWIDTH (\d+)\nHEIGHT (\d+)\nDEPTH 4\nMAXVAL 255\n/.exec(header)
          if (!dimensions) throw new Error('Expected an RGBA frame from FFmpeg')
          const width = Number(dimensions[1])
          const height = Number(dimensions[2])
          if (canvas?.width !== width || canvas.height !== height) {
            canvas = createCanvas(width, height)
            pixels = canvas.getContext('2d').createImageData(width, height)
          }
          header = ''
          read = 0
        }
        const length = Math.min(pixels!.data.length - read, chunk.length - offset)
        pixels!.data.set(chunk.subarray(offset, offset + length), read)
        offset += length
        read += length
        if (read === pixels!.data.length) {
          canvas!.getContext('2d').putImageData(pixels!, 0, 0)
          yield canvas!
          read = -1
        }
      }
    }
    const error = await done
    if (error) throw error
  } finally {
    if (child.exitCode === null) child.kill()
    await done
  }
}

type Frames = Map<string, Canvas | Image>

/** Each source is read once in presentation order. Canvases are reused on the next yield. */
export async function* videoStream(project: Project, baseDir: string, start: number, end: number) {
  const clips = activeClips(project, start, end)
  const readers = new Map<Clip, ReturnType<typeof decode>>()
  const frames: Frames = new Map()
  try {
    for (let frame = start; frame < end; frame++) {
      for (const clip of clips) {
        if (frame === clip.end) {
          await readers.get(clip)?.return(undefined)
          readers.delete(clip)
          frames.delete(clip.layer.id)
        }
        if (frame < clip.start || frame >= clip.end) continue
        const { layer } = clip
        let reader = readers.get(clip)
        if (!reader) {
          const seek = (layer.trim ?? 0) + (frame - clip.start) / project.fps
          reader = decode(resolve(baseDir, layer.src), seek, Math.min(end, clip.end) - frame, project.fps)
          readers.set(clip, reader)
        }
        const next = await reader.next()
        if (next.done) throw new Error(`No video frame for ${layer.id} in ${layer.src} at frame ${frame}`)
        frames.set(layer.id, next.value)
      }
      yield frames
    }
  } finally {
    await Promise.all([...readers.values()].map(reader => reader.return(undefined)))
  }
}

export async function videoFrames(project: Project, baseDir: string, frame: number): Promise<Frames> {
  const stream = videoStream(project, baseDir, frame, frame + 1)
  try {
    return (await stream.next()).value as Frames
  } finally {
    await stream.return(undefined)
  }
}

/** Input 0 is always the rendered picture. Delay and pad in samples to avoid drift. */
export function audioMix(project: Project, baseDir: string, start: number, end: number,
  codec: 'aac' | 'libopus' | 'pcm_s24le' = 'aac') {
  const tracks: Track[] = [...(project.audio ?? [])]
  for (const clip of activeClips(project, start, end)) {
    if (clip.layer.volume) {
      tracks.push({ ...clip.layer, start: clip.start, duration: clip.end - clip.start })
    }
  }
  const inputs: string[] = []
  const filters: string[] = []
  const samples = (frames: number) => Math.round(frames * 48000 / project.fps)
  for (const track of tracks) {
    const offset = track.start ?? 0
    const first = Math.max(start, offset)
    const last = Math.min(end, offset + (track.duration ?? project.duration))
    if (last <= first || track.volume === 0) continue
    const seek = (track.trim ?? 0) + (first - offset) / project.fps
    inputs.push('-protocol_whitelist', 'file', '-ss', String(seek), '-i', resolve(baseDir, track.src))
    const n = filters.length + 1
    const delay = samples(first - start)
    filters.push(`[${n}:a:0]aresample=48000,atrim=end_sample=${samples(last - start) - delay},` +
      `asetpts=PTS-STARTPTS,volume=${track.volume ?? 1},adelay=${delay}S:all=1[a${n}]`)
  }
  if (!filters.length) return { inputs, outputs: ['-an'] }
  const labels = filters.map((_, i) => `[a${i + 1}]`).join('')
  filters.push(`${labels}amix=inputs=${filters.length}:normalize=0,apad=whole_len=${samples(end - start)},` +
    `atrim=end_sample=${samples(end - start)}[mixed]`)
  const bitrate = codec === 'pcm_s24le' ? [] : ['-b:a', '192k']
  return { inputs, outputs: [
    '-filter_complex', filters.join(';'), '-map', '[mixed]', '-c:a', codec, ...bitrate, '-ac', '2',
  ] }
}
