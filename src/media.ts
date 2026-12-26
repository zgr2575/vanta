import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { extname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createCanvas, type Canvas, type Image, type ImageData } from '@napi-rs/canvas'
import { ffmpeg } from './ffmpeg.js'
import { timeline } from './timeline.js'
import { sample } from './time.js'
import type { Layer, Picture, Project, Scalar, Track } from './types.js'

interface VisualClip {
  layer: Picture
  start: number
  end: number
  filter: string
}

// A seek, a cache chunk and a full export must request the same raster size.
// Use the largest scale and box over the whole animation, even when seeking
// to a point that only needs a thumbnail. The easing curves never overshoot.
function peak(value: Scalar | undefined, fallback: number, absolute = false) {
  if (value === undefined) return fallback
  if (typeof value === 'number') return absolute ? Math.abs(value) : value
  let max = 0
  for (const [, v] of value.keyframes) max = Math.max(max, absolute ? Math.abs(v) : v)
  return max
}

function resize(fit: Picture['fit'], w: number, h: number) {
  const width = Math.ceil(w)
  const height = Math.ceil(h)
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) return ''
  // Scale after sampling, before FFmpeg expands pixels to RGBA and sends them
  // over the pipe. Preserve the source aspect ratio until the final Skia crop.
  const ratio = `${fit === 'contain' ? 'min' : 'max'}(${width}/iw,${height}/ih)`
  const x = fit === 'stretch' ? width : `ceil(iw*${ratio})`
  const y = fit === 'stretch' ? height : `ceil(ih*${ratio})`
  return `,scale='min(iw,${x})':'min(ih,${y})':flags=lanczos`
}

export function activeClips(project: Project, first: number, limit: number, selected?: readonly number[]) {
  const result: VisualClip[] = []
  function visit(layers: Layer[], offset: number, until: number, w: number, h: number,
    parentScale: number, samples?: readonly number[]) {
    for (const layer of layers) {
      if (layer.type !== 'video' && layer.type !== 'group') continue
      const start = offset + (layer.start ?? 0)
      const end = Math.min(until, start + (layer.duration ?? Infinity))
      if (start >= limit || end <= first || end <= start) continue
      const width = peak(layer.width, w)
      const height = peak(layer.height, h)
      const scale = parentScale * peak(layer.scale, 1, true)
      if (scale === 0 || width <= 0 || height <= 0 || peak(layer.opacity, 1) <= 0) continue
      const visible = samples?.filter(frame => {
        if (frame < start || frame >= end) return false
        const t = frame - start
        return sample(layer.opacity, t, 1) > 0 && sample(layer.scale, t, 1) !== 0 &&
          sample(layer.width, t, w) > 0 && sample(layer.height, t, h) > 0
      })
      if (visible?.length === 0) continue
      if (layer.type === 'group') {
        visit(layer.children, start, end, width, height, scale, visible)
      } else {
        const filter = layer.decodeSize === 'display' ? resize(layer.fit, width * scale, height * scale) : ''
        result.push({ layer, start, end, filter })
      }
    }
  }
  const samples = selected ?? (limit === first + 1 ? [first] : undefined)
  visit(project.layers, 0, project.duration, project.width, project.height, 1, samples)
  return result
}

// Share a probe even when several trims of the same WebM start together.
const codecs = new Map<string, { stamp: string, args: Promise<string[]> }>()

// FFmpeg's native VP9 decoder discards WebM's separate alpha stream. Only
// override it for tagged VP9, as a WebM file may also contain VP8 or AV1.
async function decoder(file: string) {
  if (extname(file).toLowerCase() !== '.webm') return []
  try {
    const { ino, size, mtimeNs, ctimeNs } = await stat(file, { bigint: true })
    const stamp = [ino, size, mtimeNs, ctimeNs].join(':')
    const known = codecs.get(file)
    if (known?.stamp === stamp) return await known.args
    const args = promisify(execFile)('ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'file', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name:stream_tags=alpha_mode', '-of', 'default=nw=1', file,
    ], { windowsHide: true }).then(({ stdout }) =>
      /codec_name=vp9/i.test(stdout) && /tag:alpha_mode=1/i.test(stdout) ? ['-c:v', 'libvpx-vp9'] : [])
    if (!known && codecs.size >= 64) codecs.delete(codecs.keys().next().value!)
    codecs.set(file, { stamp, args })
    try {
      return await args
    } catch (error) {
      if (codecs.get(file)?.args === args) codecs.delete(file)
      throw error
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return []
}

// PAM carries the post-rotation dimensions without temporary files or PNG compression.
async function* decode(file: string, seek: number, count: number, fps: number, filter: string, offsets?: number[]) {
  const codec = await decoder(file)
  // Drop the unsampled frames *after* the same fps conversion as a full export.
  // Passthrough keeps the muxer from filling these gaps with repeated frames.
  const select = offsets && offsets.length !== count
    ? `,trim=end_frame=${offsets.at(-1)! + 1},select='${offsets.map(n => `eq(n,${n})`).join('+')}'` : ''
  const { child, done } = ffmpeg([
    ...codec, '-threads', '2', '-filter_threads', '2', '-protocol_whitelist', 'file',
    '-ss', String(seek), '-noaccurate_seek', '-i', file, '-map', '0:v:0',
    '-vf', `tpad=stop_mode=clone:stop=-1,fps=${fps}:start_time=0:round=up${select}${filter}`,
    '-frames:v', String(offsets?.length ?? count), '-fps_mode', 'passthrough',
    '-pix_fmt', 'rgba', '-c:v', 'pam', '-threads:v', '1',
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

/** Request consecutive frames or up to 64 ascending samples in project time.
 * The returned canvases are borrowed until the next yield. */
export async function* videoStream(project: Project, baseDir: string, start: number, end: number, selected?: readonly number[]) {
  if (selected && (selected.length > 64 || selected.some((f, i) =>
    !Number.isSafeInteger(f) || f < start || f >= end || (i > 0 && f <= selected[i - 1])))) {
    throw new RangeError('Expected up to 64 increasing frame numbers in the requested range')
  }
  // Repeated placements of the same footage (e.g. a crop and a full frame)
  // can share one decoder and one canvas when their sample clocks match.
  const channels = new Map<string, VisualClip & { ids: string[] }>()
  for (const clip of activeClips(project, start, end, selected)) {
    const { layer, filter } = clip
    const key = JSON.stringify([layer.src, layer.trim ?? 0, clip.start, clip.end, filter])
    const existing = channels.get(key)
    if (existing) existing.ids.push(layer.id)
    else channels.set(key, { ...clip, ids: [layer.id] })
  }
  const clips = [...channels.values()]
  const readers = new Map<VisualClip, ReturnType<typeof decode>>()
  const frames: Frames = new Map()
  // Each decoder already uses two threads. Bound simultaneous reads, and
  // consume each batch in source order regardless of which pipe fills first.
  const concurrency = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)))
  const active: typeof clips = []
  function advance(clip: typeof clips[number], frame: number, index: number) {
    const { layer } = clip
    let reader = readers.get(clip)
    if (!reader) {
      const seek = (layer.trim ?? 0) + (frame - clip.start) / project.fps
      const until = Math.min(end, clip.end)
      const offsets = selected?.slice(index).filter(f => f < until).map(f => f - frame)
      reader = decode(resolve(baseDir, layer.src), seek, until - frame, project.fps, clip.filter, offsets)
      readers.set(clip, reader)
    }
    return reader.next()
  }
  function place(clip: typeof clips[number], next: IteratorResult<Canvas, void>, frame: number) {
    const { layer, ids } = clip
    if (next.done) throw new Error(`No video frame for ${layer.id} in ${layer.src} at frame ${frame}`)
    for (const id of ids) frames.set(id, next.value)
  }
  try {
    for (let i = 0; i < (selected?.length ?? end - start); i++) {
      const frame = selected ? selected[i] : start + i
      active.length = 0
      for (const clip of clips) {
        if (frame >= clip.end && readers.has(clip)) {
          await readers.get(clip)?.return(undefined)
          readers.delete(clip)
          for (const id of clip.ids) frames.delete(id)
        }
        if (frame >= clip.start && frame < clip.end) active.push(clip)
      }
      for (let j = 0; j < active.length; j += concurrency) {
        if (concurrency === 1 || j + 1 === active.length) {
          place(active[j], await advance(active[j], frame, i), frame)
        } else {
          const batch = active.slice(j, j + concurrency)
          const results = await Promise.all(batch.map(clip => advance(clip, frame, i)))
          for (let k = 0; k < batch.length; k++) place(batch[k], results[k], frame)
        }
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
  // Picture visibility does not mute clip audio, including audio-only layers.
  for (const clip of timeline(project.layers, 0, project.duration)) {
    if (clip.layer.type === 'video' && clip.layer.volume && clip.start < end && clip.end > start) {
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
