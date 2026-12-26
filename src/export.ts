import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { prepare } from './draw.js'
import { ffmpeg } from './ffmpeg.js'
import { activeClips, audioMix, videoStream } from './media.js'
import { frameRuns } from './timeline.js'
import type { Project } from './types.js'

export interface RenderOptions {
  start?: number
  /** Exclusive. Defaults to the end of the composition. */
  end?: number
  workers?: number
  crf?: number
  preset?: string
  mute?: boolean
}

export async function loadRenderer(project: Project, baseDir: string) {
  const renderer = await prepare(project, baseDir)
  const error = renderer.issues.find(issue => issue.severity === 'error')
  if (error) throw new Error(error.message)
  return renderer
}

async function* pixels(project: Project, baseDir: string, start: number, end: number, count: number) {
  const runs = frameRuns(project, start, end)
  // Splitting a video stream between workers would require repeated seeks.
  if (count === 1 || activeClips(project, start, end).length) {
    const renderer = await loadRenderer(project, baseDir)
    let frame = start
    let run = runs.next()
    let buffer: Buffer
    for await (const videos of videoStream(project, baseDir, start, end)) {
      if (!run.done && frame === run.value.frame) {
        buffer = renderer.draw(frame, videos).canvas.data()
        run = runs.next()
      }
      yield buffer!
      frame++
    }
    return
  }

  // One reusable frame per worker. A slot is returned only after the encoder
  // consumes its contents, so a slow first frame cannot grow a reorder queue.
  function schedule(worker: Worker, buffer: Buffer, run: { frame: number, repeat: number }) {
    const ready = once(worker, 'message').then(() => null, (error: Error) => error)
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
        workerData: { project, baseDir, memory },
        execArgv: [],
      })
      workers.push(worker)
      slots.push(schedule(worker, Buffer.from(memory), run.value))
    }
    while (slots.length) {
      const slot = slots.shift()!
      const error = await slot.ready
      if (error) throw error
      for (let i = 0; i < slot.repeat; i++) yield slot.buffer
      const run = runs.next()
      if (!run.done) slots.push(schedule(slot.worker, slot.buffer, run.value))
    }
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()))
  }
}

async function encode(outputPath: string, args: string[], frames?: AsyncIterable<Buffer>) {
  const dir = dirname(outputPath)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, `.vanta-${randomUUID()}.mp4`)
  const { child, done } = ffmpeg([...args, '-movflags', '+faststart', temp])
  try {
    if (frames) {
      for await (const frame of frames) {
        // Both canvas.data() and the worker slots are borrowed memory.
        await new Promise<void>((resolve, reject) => {
          child.stdin.write(frame, error => error ? reject(error) : resolve())
        })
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

function range(project: Project, baseDir: string, options: RenderOptions) {
  const { start = 0, end = project.duration } = options
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > project.duration || start >= end) {
    throw new RangeError(`Expected a non-empty frame range within [0, ${project.duration})`)
  }
  const audio = options.mute ? { inputs: [], outputs: ['-an'] } : audioMix(project, baseDir, start, end)
  return { start, end, ...audio }
}

export async function renderRange(project: Project, baseDir: string, outputPath: string, options: RenderOptions = {}) {
  const { workers = 1, crf = 18, preset = 'veryfast' } = options
  const { start, end, inputs, outputs } = range(project, baseDir, options)
  if (!Number.isInteger(workers) || workers < 1 || workers > 32) throw new RangeError('Expected 1 to 32 workers')
  if (!(crf >= 0 && crf <= 51)) throw new RangeError('CRF must be between 0 and 51')
  if (project.width % 2 || project.height % 2) throw new RangeError('MP4 requires even width and height')
  await encode(outputPath, [
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s:v', `${project.width}x${project.height}`,
    '-framerate', String(project.fps), '-i', 'pipe:0', ...inputs, '-map', '0:v:0', ...outputs,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', preset,
  ], pixels(project, baseDir, start, end, Math.min(workers, end - start)))
}

/** Mix the complete soundtrack once, after joining cached or distributed renders. */
export async function muxAudio(project: Project, baseDir: string, videoPath: string, outputPath: string, options: RenderOptions = {}) {
  const { inputs, outputs } = range(project, baseDir, options)
  await encode(outputPath, [
    '-protocol_whitelist', 'file', '-i', videoPath, ...inputs, '-map', '0:v:0', ...outputs, '-c:v', 'copy',
  ])
}
