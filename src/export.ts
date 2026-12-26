import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, rename, rm } from 'node:fs/promises'
import { availableParallelism, freemem } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Canvas } from '@napi-rs/canvas'
import { prepare } from './draw.js'
import { ffmpeg } from './ffmpeg.js'
import { encodeNative, type FrameBlock } from './native-encode.js'
import { prepareGpu } from './gpu.js'
import { recordNative } from './native.js'
import { activeClips, audioMix, videoStream } from './media.js'
import { frameRuns, holds, timeline, type FrameRun } from './timeline.js'
import type { Project } from './types.js'
export { draft } from './output.js'

export interface RenderOptions {
  start?: number
  /** Exclusive. Defaults to the end of the composition. */
  end?: number
  workers?: number
  crf?: number
  preset?: string
  mute?: boolean
  encoder?: 'x264' | 'nvenc'
  quality?: 'standard' | 'high' | 'studio'
}

export async function loadRenderer(project: Project, baseDir: string) {
  const renderer = await prepare(project, baseDir)
  const error = renderer.issues.find(issue => issue.severity === 'error')
  if (error) throw new Error(error.message)
  return renderer
}

function encoding(outputPath: string, { crf, preset, encoder = 'x264', quality: profile = 'standard' }: RenderOptions) {
  const ext = extname(outputPath).toLowerCase()
  if (!['standard', 'high', 'studio'].includes(profile)) throw new Error('Unknown quality profile')
  if (profile !== 'standard' && ext !== '.mp4') throw new Error('Quality profiles apply only to MP4')
  if (encoder === 'nvenc') {
    if (ext !== '.mp4') throw new Error('NVENC requires MP4 output')
    if (profile === 'studio') throw new Error('Studio 4:4:4 requires x264')
    if (crf !== undefined) throw new Error('NVENC uses constant quality. Omit --crf.')
    return {
      format: 'yuv420p', audio: 'aac',
      video: ['-c:v', 'h264_nvenc', '-preset', preset ?? 'p4', '-cq', profile === 'high' ? '16' : '19', '-b:v', '0'],
    } as const
  }
  if (preset !== undefined && ext !== '.mp4') throw new Error('The encoder preset applies only to MP4')
  if (ext === '.mov') {
    if (crf !== undefined) throw new Error('ProRes 4444 uses a fixed profile. Omit CRF for MOV output.')
    return {
      format: 'yuva444p10le', audio: 'pcm_s24le',
      video: ['-c:v', 'prores_ks', '-profile:v', '4', '-alpha_bits', '16'],
    } as const
  }
  const quality = crf ?? { standard: 18, high: 15, studio: 12 }[profile]
  if (!(quality >= 0 && quality <= 51)) throw new RangeError('CRF must be between 0 and 51')
  if (ext === '.webm') {
    return {
      format: 'yuva420p', audio: 'libopus',
      video: ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(quality),
        '-cpu-used', '4', '-row-mt', '1', '-auto-alt-ref', '0'],
    } as const
  }
  if (ext !== '.mp4') throw new Error('Expected an .mp4, .webm or .mov output path')
  return {
    format: profile === 'studio' ? 'yuv444p' : 'yuv420p', audio: 'aac',
    video: ['-c:v', 'libx264', '-crf', String(quality), '-preset', preset ?? 'veryfast'],
  } as const
}

/** Reserve headroom for FFmpeg, the OS and up to eight RGBA surfaces per worker. */
function workerCount(project: Project, start: number, end: number) {
  const area = project.width * project.height
  if (end - start < 60) return 1
  // A small, busy interface can cost more to paint than a full 4K title.
  let work = 0
  for (const span of timeline(project.layers, 0, project.duration)) {
    const frames = Math.min(span.end, end) - Math.max(span.start, start)
    if (frames <= 0) continue
    const layer = span.layer
    const weight = 'shadow' in layer && layer.shadow ? 10
      : layer.type === 'text' || layer.type === 'path' ? 3 : layer.type === 'group' ? 0 : 1
    work += frames * weight
  }
  const heavy = work >= 120 * (end - start)
  if (!heavy && area < 2560 * 1440) return 1
  const cap = heavy && area <= 1920 * 1080 ? 6 : 4
  return Math.max(1, Math.min(cap, Math.floor(availableParallelism() / 4), Math.floor(freemem() / (area * 64))))
}

// Skia stores premultiplied RGBA. Alpha-capable codecs need straight colors,
// especially along anti-aliased edges and through partial-opacity fades.
export function frameBytes(canvas: Canvas, alpha: boolean) {
  if (!alpha) return canvas.data()
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
}

function transfers(project: Project, start: number, end: number, format: string, graded: boolean) {
  const stills = holds(project, start, end)
  const runs = frameRuns(project, start, end, stills)
  const convert = graded
    ? `scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int,format=${format},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`
    : `format=${format}`
  if (!stills.length) return { runs, filter: graded ? ['-vf', convert] : [] }

  // Bound the FFmpeg expression even on a timeline of thousands of cuts.
  // Shorter holds outside this budget still reuse their rendered pixels.
  const selected = stills.length <= 128 ? stills
    : stills.toSorted((a, b) => b.repeat - a.repeat).slice(0, 128).sort((a, b) => a.frame - b.frame)
  const compressed = new Set(selected.map(run => run.frame))
  let skipped = 0
  const offsets = selected.map(({ frame, repeat }) => {
    const next = frame - start - skipped + 1
    skipped += repeat - 1
    return { next, skipped }
  })
  // A flat sum can exceed libavutil's expression depth limit.
  function offset(lo: number, hi: number): string {
    if (lo === hi) return String(lo ? offsets[lo - 1].skipped : 0)
    const mid = (lo + hi) >>> 1
    return `if(lt(N,${offsets[mid].next}),${offset(lo, mid)},${offset(mid + 1, hi)})`
  }
  function* inputs() {
    for (const run of runs) {
      yield run.repeat > 1 && compressed.has(run.frame) ? { frame: run.frame, repeat: 1 } : run
    }
  }

  // Convert each input once, place it on the original frame clock, then let
  // fps duplicate references. The extra clone marks the exclusive out point
  // even when the last input is held for the entire movie.
  const filter = `${convert},tpad=stop_mode=clone:stop=1,setpts='N+${offset(0, offsets.length)}',` +
    `fps=${project.fps},trim=end_frame=${end - start}`
  return { runs: inputs(), filter: ['-vf', filter] }
}

async function* pixels(project: Project, baseDir: string, start: number, end: number,
  count: number, runs: Generator<FrameRun>, alpha: boolean) {
  const gpu = prepareGpu(project, start, end)
  if (gpu) {
    recordNative('gpu')
    try {
      for (const { frame, repeat } of runs) yield { data: gpu.draw(frame), repeat }
    } finally {
      gpu.close()
    }
    return
  }
  // Splitting a video stream between workers would require repeated seeks.
  if (count === 1 || activeClips(project, start, end).length) {
    const renderer = await loadRenderer(project, baseDir)
    let frame = start
    let run = runs.next()
    for await (const videos of videoStream(project, baseDir, start, end)) {
      if (!run.done && frame === run.value.frame) {
        const buffer = frameBytes(renderer.draw(frame, videos).canvas, alpha)
        yield { data: buffer, repeat: run.value.repeat }
        run = runs.next()
      }
      frame++
    }
    return
  }

  // One reusable frame per worker. A slot is returned only after the encoder
  // consumes its contents, so a slow first frame cannot grow a reorder queue.
  function schedule(worker: Worker, buffer: Buffer, run: FrameRun) {
    const ready = once(worker, 'message').then(([motion]) => {
      if (motion) recordNative('motion')
      return null
    }, (error: Error) => error)
    worker.postMessage(run.frame)
    return { worker, buffer, ready, repeat: run.repeat }
  }
  const workers: Worker[] = []
  const slots: ReturnType<typeof schedule>[] = []
  try {
    for (let i = 0; i < count; i++) {
      const run = runs.next()
      if (run.done) break
      const memory = new SharedArrayBuffer(project.width * project.height * 4)
      const worker = new Worker(new URL('./draw-worker.js', import.meta.url), {
        workerData: { project, baseDir, memory, alpha },
        execArgv: [],
      })
      workers.push(worker)
      slots.push(schedule(worker, Buffer.from(memory), run.value))
    }
    while (slots.length) {
      const slot = slots.shift()!
      const error = await slot.ready
      if (error) throw error
      yield { data: slot.buffer, repeat: slot.repeat }
      const run = runs.next()
      if (!run.done) slots.push(schedule(slot.worker, slot.buffer, run.value))
    }
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
}

async function encode(outputPath: string, args: string[], frames?: AsyncIterable<FrameBlock>) {
  const dir = dirname(outputPath)
  await mkdir(dir, { recursive: true })
  const ext = extname(outputPath).toLowerCase()
  const temp = join(dir, `.vanta-${randomUUID()}${ext}`)
  const flags = ext === '.webm' ? [] : ['-movflags', '+faststart']
  const { child, done } = ffmpeg([...args, ...flags, temp])
  try {
    if (frames) {
      for await (const { data, repeat } of frames) {
        // Both canvas.data() and the worker slots are borrowed memory.
        for (let i = 0; i < repeat; i++) {
          await new Promise<void>((resolve, reject) => {
            child.stdin.write(data, error => error ? reject(error) : resolve())
          })
        }
      }
    }
    child.stdin.end()
    const error = await done
    if (error) throw error
    await rename(temp, outputPath)
  } catch (error) {
    child.kill()
    const failure = await done
    await rm(temp, { force: true })
    if (failure && ['EPIPE', 'EOF', 'ERR_STREAM_DESTROYED'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw failure
    }
    throw error
  }
}

function range(project: Project, baseDir: string, options: RenderOptions, codec?: ReturnType<typeof encoding>['audio']) {
  const { start = 0, end = project.duration } = options
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > project.duration || start >= end) {
    throw new RangeError(`Expected a non-empty frame range within [0, ${project.duration})`)
  }
  const audio = options.mute ? { inputs: [], outputs: ['-an'] } : audioMix(project, baseDir, start, end, codec)
  return { start, end, ...audio }
}

export async function renderRange(project: Project, baseDir: string, outputPath: string, options: RenderOptions = {}) {
  const { format, video, audio } = encoding(outputPath, options)
  const alpha = format.startsWith('yuva')
  const { start, end, inputs, outputs } = range(project, baseDir, options, audio)
  const workers = options.workers ?? workerCount(project, start, end)
  if (!Number.isInteger(workers) || workers < 1 || workers > 32) throw new RangeError('Expected 1 to 32 workers')
  if (!alpha && (project.width % 2 || project.height % 2)) throw new RangeError('MP4 requires even width and height')
  if (process.env.VANTA_NATIVE_ENCODE === '1' && extname(outputPath).toLowerCase() === '.mp4') {
    const blocks = pixels(project, baseDir, start, end, Math.min(workers, end - start), frameRuns(project, start, end), false)
    const mix = inputs.length ? (temp: string) => muxAudio(project, baseDir, temp, outputPath, options) : undefined
    if (await encodeNative(project, outputPath, options.quality ?? 'standard', video, blocks, mix)) return
  }
  const graded = options.quality === 'high' || options.quality === 'studio'
  const { runs, filter } = transfers(project, start, end, format, graded)
  const color = graded ? ['-color_primaries', 'bt709', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'] : []
  // Scheduling a color conversion on every logical core costs more than
  // the conversion for small frames on high-core-count machines.
  const threads = availableParallelism() >= 16 && project.width * project.height <= 1920 * 1080
    ? ['-filter_threads', '4'] : []
  await encode(outputPath, [
    ...threads, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s:v', `${project.width}x${project.height}`,
    '-framerate', String(project.fps), '-i', 'pipe:0', ...inputs, '-map', '0:v:0', ...outputs,
    ...filter, ...video, ...color, '-pix_fmt', format,
  ], pixels(project, baseDir, start, end, Math.min(workers, end - start), runs, alpha))
}

/** Concatenate and mix in one pass without writing a second full-size movie. */
export async function muxAudio(project: Project, baseDir: string, videoPath: string, outputPath: string,
  options: RenderOptions & { concat?: boolean } = {}) {
  if (extname(outputPath).toLowerCase() !== '.mp4') throw new Error('Cached segments require MP4 output')
  const { inputs, outputs } = range(project, baseDir, options)
  // Preserve timestamps even when the final chunk is too short for B-frames.
  const concat = options.concat ? ['-xerror', '-f', 'concat', '-safe', '1'] : []
  const timestamps = options.concat ? ['-bsf:v', 'setts=pts=PTS:dts=STARTDTS+N*DURATION'] : []
  await encode(outputPath, [
    ...concat, '-protocol_whitelist', 'file', '-i', videoPath, ...inputs, '-map', '0:v:0', ...outputs,
    '-c:v', 'copy', ...timestamps,
  ])
}
