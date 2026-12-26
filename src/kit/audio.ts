// Frame-based cue and ducking conventions adapted from the MIT motion kit.
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { ffmpeg } from '../ffmpeg.js'
import { mediaDuration } from '../probe.js'
import type { Project } from '../types.js'

interface Sound {
  src: string
  volume?: number
  /** Fade lengths in frames. */
  fadeIn?: number
  fadeOut?: number
}

export interface Cue extends Sound {
  /** Frame at which the transient lands. */
  at: number
  leadMs?: number
  maxS?: number
  rate?: number
}

export interface Music extends Sound {
  startFrom?: number
  enterAt?: number
  endAt?: number
  duck?: number[]
  duckBy?: number
  breaths?: number[]
  breathLen?: number
}

export interface Score {
  music?: Music | Music[]
  cues?: Cue[]
  normalize?: boolean
  limiter?: boolean
}

export const db = (decibels: number) => 10 ** (decibels / 20)

export function beats(bpm: number, offset = 0, fps = 30) {
  if (![bpm, fps].every(n => Number.isFinite(n) && n > 0) || !Number.isFinite(offset)) {
    throw new RangeError('Invalid beat grid')
  }
  const len = 60 * fps / bpm
  const at = (n: number) => Math.round(offset + n * len)
  return {
    len, at, bar: (n: number) => at(4 * n),
    snap: (frame: number) => at(Math.round((frame - offset) / len)),
    half: (frame: number) => at(Math.round(2 * (frame - offset) / len) / 2),
  }
}

function value(n: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isFinite(n) || n < min || n > max) throw new RangeError(`Expected a number in [${min}, ${max}]`)
  return n
}

const hz = 48_000

/** Replace the soundtrack of an existing MP4 without re-encoding its picture. */
export async function mixScore(project: Pick<Project, 'fps' | 'duration'>, baseDir: string,
  videoPath: string, outputPath: string, score: Score): Promise<void> {
  const { duration, fps } = project
  if (!Number.isSafeInteger(duration) || duration < 1 || !Number.isFinite(fps) || fps <= 0) throw new Error('Invalid project clock')
  if (extname(outputPath).toLowerCase() !== '.mp4') throw new Error('Score output must be an MP4')
  const music = Array.isArray(score.music) ? score.music : score.music ? [score.music] : []
  const cues = score.cues ?? []
  const count = music.length + cues.length
  if (count < 1 || count > 64) throw new Error('Expected 1 to 64 score inputs')
  const samples = (frames: number) => Math.round(value(frames) * hz / fps)
  const event = (f: number) => {
    if (!Number.isInteger(f)) throw new Error('Expected an integer event frame')
    return samples(value(f, 0, duration - 1))
  }
  const total = samples(duration)
  const output = resolve(outputPath)
  const dest = await stat(output, { bigint: true }).catch(() => null)
  const inputs: string[] = []
  const graph: string[] = []
  const lengths = new Map<string, number>()
  async function input(path: string) {
    if (dest) {
      const source = await stat(path, { bigint: true })
      if (source.ino === dest.ino && source.dev === dest.dev) throw new Error('Output would overwrite an input')
    }
    inputs.push('-protocol_whitelist', 'file', '-i', path)
  }
  await input(resolve(videoPath))

  for (const track of [...music, ...cues]) {
    const path = resolve(baseDir, track.src)
    await input(path)
    const cue = 'at' in track
    const speed = cue ? value(track.rate ?? 1, 0.25, 4) : 1
    const rate = Math.round(hz * speed)
    const start = cue ? event(track.at) - Math.round(value(track.leadMs ?? 0) * hz / 1000 / speed)
      : event(track.enterAt ?? 0)
    const trim = cue ? Math.max(0, -start) : Math.round(value(track.startFrom ?? 0) * hz)
    const delay = Math.max(0, start)
    const end = cue ? (track.maxS === undefined ? total : Math.min(total, start + Math.round(value(track.maxS) * hz)))
      : samples(value(track.endAt ?? duration, 0, duration))
    const fadeIn = samples(track.fadeIn ?? (cue ? 0 : 1))
    const fadeOut = samples(track.fadeOut ?? (cue ? 0 : 45))
    let size = end - delay
    if (fadeOut || trim) {
      if (!lengths.has(path)) lengths.set(path, await mediaDuration(path))
      size = Math.min(size, Math.round(lengths.get(path)! * hz * hz / rate) - trim)
    }
    if (size < 1) throw new Error(`No playable audio in ${track.src} at the selected time`)
    const filters = [`aresample=${hz}`, 'aformat=channel_layouts=stereo:sample_fmts=fltp']
    if (rate !== hz) filters.push(`asetrate=${rate}`, `aresample=${hz}`)
    filters.push(`atrim=start_sample=${trim}:end_sample=${trim + size}`, 'asetpts=PTS-STARTPTS',
      `volume=${value(track.volume ?? (cue ? 0.6 : 0.55))}`)
    if (fadeIn) filters.push(`afade=t=in:ss=0:ns=${Math.min(fadeIn, size)}`)
    if (fadeOut) filters.push(`afade=t=out:ss=${Math.max(0, size - fadeOut)}:ns=${Math.min(fadeOut, size)}`)

    if (!cue) {
      // n counts samples in this trimmed track. Combine overlapping dips by
      // their minimum gain, so adjacent hits never compound attenuation.
      const dips: string[] = []
      for (const f of track.duck ?? []) {
        const hit = event(f) - delay
        const depth = value(track.duckBy ?? 0.45, 0, 1)
        dips.push(`1-${depth}*max(0,1-max((${hit}-n)/${samples(2)},(n-(${hit}))/${samples(14)}))`)
      }
      for (const f of track.breaths ?? []) {
        const hit = event(f) - delay
        const from = hit - samples(track.breathLen ?? 6)
        dips.push(`if(lt(n,${hit}),clip((${from}-n)/${samples(3)},0.08,1),1)`)
      }
      if (dips.length > 64) throw new Error('Expected at most 64 gain events per track')
      if (dips.length) filters.push(`aeval='val(ch)*(${dips.reduce((a, b) => `min(${a},${b})`)})':c=same`)
    }
    if (delay) filters.push(`adelay=${delay}S:all=1`)
    const n = graph.length + 1
    graph.push(`[${n}:a:0]${filters.join(',')}[track${n}]`)
  }
  const labels = graph.map((_, i) => `[track${i + 1}]`).join('')
  const master = [`amix=inputs=${count}:normalize=0`]
  if (score.normalize) master.push('loudnorm=I=-16:LRA=10:TP=-1.5', `aresample=${hz}`)
  if (score.limiter !== false) master.push('alimiter=limit=0.95:level=false:latency=true')
  // A resampler flush after loudnorm can put a gap in the last AAC packets.
  // The mix is contiguous and trimmed in samples, so clock it by sample count.
  master.push(`apad=whole_len=${total}`, `atrim=end_sample=${total}`, 'asetpts=N/SR/TB')
  graph.push(labels + master.join(',') + '[score]')
  await mkdir(dirname(output), { recursive: true })
  const work = await mkdtemp(join(dirname(output), '.vanta-score-'))
  try {
    const movie = join(work, 'movie.mp4')
    const script = join(work, 'filters.txt')
    await writeFile(script, graph.join(';\n'))
    const { done } = ffmpeg([...inputs, '-filter_complex_script', script, '-map', '0:v:0', '-map', '[score]',
      '-c:v', 'copy', '-c:a', 'aac', '-ar', String(hz), '-b:a', '192k', '-movflags', '+faststart', movie])
    const error = await done
    if (error) throw error
    await rename(movie, output)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
