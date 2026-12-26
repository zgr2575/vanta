import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { nativeCacheKey } from './native.js'
import type { Layer, Project } from './types.js'

export interface SegmentOptions {
  cache: string
  chunk?: number
  part?: string
  join?: boolean
  workers?: number
  jobs?: number
  quality?: 'standard' | 'high' | 'studio'
  crf?: number
  preset?: string
  mute?: boolean
}

function partition(part?: string) {
  if (part === undefined) return [0, 1]
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(part)
  const index = Number(match?.[1])
  const count = Number(match?.[2])
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || index > count) {
    throw new RangeError('Expected --part i/n with 1 <= i <= n, e.g. 1/3')
  }
  return [index - 1, count]
}

export async function digest(path: string) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path, { highWaterMark: 512 * 1024 })) hash.update(bytes)
  return hash.digest('hex')
}

// A single render shares in-flight reads between chunks and the whole-movie
// fingerprint. Never trust a previous invocation's file metadata.
export function assetHasher(baseDir: string) {
  const pending = new Map<string, Promise<string>>()
  return (src: string) => {
    const file = resolve(baseDir, src)
    const existing = pending.get(file)
    if (existing) return existing
    const hash = digest(file)
    pending.set(file, hash)
    return hash
  }
}

export function cacheSettings(options: SegmentOptions) {
  const { jobs, quality = 'standard', preset = 'veryfast' } = options
  if (jobs !== undefined && (!Number.isInteger(jobs) || jobs < 1 || jobs > 32)) {
    throw new RangeError('Expected --jobs between 1 and 32')
  }
  if (!['standard', 'high', 'studio'].includes(quality)) throw new RangeError('Expected --quality standard, high or studio')
  const crf = options.crf ?? { standard: 18, high: 15, studio: 12 }[quality]
  const native = nativeCacheKey()
  return { quality, crf, preset, ...(native && { native }) }
}

function jobLimit(project: Project, { jobs, workers = 1, join }: SegmentOptions) {
  if (!Number.isInteger(workers) || workers < 1 || workers > 32) throw new RangeError('Expected 1 to 32 workers')
  if (join) return 1 // Report the first gap in timeline order.
  const cores = availableParallelism()
  if (jobs !== undefined) {
    // Reserve a core per encoder and cap the combined drawing worker pools.
    return Math.max(1, Math.min(jobs, Math.floor(cores / (workers + 1)), Math.floor(32 / workers)))
  }
  // x264 and color conversion already use multiple threads.
  const pixels = project.width * project.height
  if (workers > 1 || pixels > 1920 * 1080) return 1
  return Math.max(1, Math.min(pixels > 1280 * 720 ? 2 : 4, Math.floor(cores / 4)))
}

// Stop claiming work on failure, but let every active encoder clean up before
// propagating the error. Only the running jobs retain a filtered scene.
export async function parallel(count: number, limit: number, task: (index: number) => Promise<void>) {
  let next = 0
  async function worker() {
    try {
      while (next < count) await task(next++)
    } catch (error) {
      next = count
      throw error
    }
  }
  const results = await Promise.allSettled(Array.from({ length: Math.min(count, limit) }, worker))
  const failure = results.find(result => result.status === 'rejected')
  if (failure) throw failure.reason
}

async function chunkName(key: string, path: string) {
  return `${key}.${await digest(path)}.mp4`
}

// Intersect in parent time, then pass the clipped interval down in local time.
// Keep original offsets so animations and video seeks still use the project clock.
function scene(project: Project, start: number, end: number) {
  const sources = new Set<string>()
  const families = new Set<string>()
  function active(layers: Layer[], from: number, to: number) {
    const result: Layer[] = []
    for (const layer of layers) {
      const offset = layer.start ?? 0
      const first = Math.max(0, from - offset)
      const last = Math.min(to - offset, layer.duration ?? Infinity)
      if (last <= first || layer.opacity === 0 || layer.scale === 0) continue
      if (layer.type === 'group') {
        const children = active(layer.children, first, last)
        if (children.length) result.push({ ...layer, children })
      } else if (layer.type === 'image' || layer.type === 'video') {
        sources.add(layer.src)
        result.push({ ...layer, volume: undefined })
      } else {
        if (layer.type === 'text') families.add(layer.fontFamily ?? 'sans-serif')
        result.push(layer)
      }
    }
    return result
  }
  const layers = active(project.layers, start, end)
  const fonts = (project.fonts ?? []).filter(font => families.has(font.family))
  for (const font of fonts) sources.add(font.src)
  return { video: { ...project, layers, fonts, audio: undefined }, sources }
}

function cacheKey(video: Project, hashes: Map<string, string>, start: number, end: number, settings: ReturnType<typeof cacheSettings>) {
  const { width, height, fps, background, layers, fonts } = video
  // Bump the version when the renderer or its encoding defaults change.
  const input = { version: 2, width, height, fps, background, start, end, ...settings, layers, fonts }
  const json = JSON.stringify(input, (key, value) => {
    if (key === 'src') return hashes.get(value)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
  })
  return createHash('sha256').update(json).digest('hex')
}

// A single rename publishes both the chunk and its checksum. An interrupted
// copy from another machine won't pass as a hit, even if it has a valid name.
async function indexCache(cache: string) {
  const files = new Map<string, string[]>()
  for (const file of await readdir(cache, { withFileTypes: true })) {
    const match = /^([0-9a-f]{64})\.[0-9a-f]{64}\.mp4$/.exec(file.name)
    if (!file.isFile() || !match) continue
    const names = files.get(match[1]) ?? []
    names.push(file.name)
    files.set(match[1], names)
  }
  return files
}

async function assemble(project: Project, baseDir: string, output: string, options: SegmentOptions, list: string[]) {
  const { muxAudio } = await import('./export.js')
  const manifest = resolve(options.cache, randomUUID() + '.ffconcat')
  try {
    // Only generated basenames reach the concat parser. User paths stay in argv.
    await writeFile(manifest, list.join('\n') + '\n', { flag: 'wx' })
    await muxAudio(project, baseDir, manifest, resolve(output), { mute: options.mute, concat: true })
  } finally {
    await rm(manifest, { force: true })
  }
}

/** Render a round-robin subset, require a complete cache, or fill and join in one pass. */
export async function renderSegments(project: Project, baseDir: string, output: string, options: SegmentOptions) {
  return renderChunks(project, baseDir, output, options, assetHasher(baseDir))
}

export async function renderChunks(project: Project, baseDir: string, output: string, options: SegmentOptions,
  hashAsset: ReturnType<typeof assetHasher>) {
  if (!options.cache?.trim()) throw new Error('Expected a --cache directory')
  if (options.part !== undefined && options.join) throw new Error('--part and --join are mutually exclusive')
  if (options.part === undefined && !output.trim()) throw new Error('Expected an output path')
  if (!Number.isSafeInteger(project.duration) || project.duration < 1 || !Number.isFinite(project.fps) || project.fps <= 0) {
    throw new RangeError('Expected a positive frame count and frame rate')
  }
  const [first, stride] = partition(options.part)
  const chunk = options.chunk ?? Math.max(1, Math.round(2 * project.fps))
  if (!Number.isSafeInteger(chunk) || chunk < 1) throw new RangeError('Expected a positive integer --chunk')
  const settings = cacheSettings(options)
  const jobs = jobLimit(project, options)
  const { workers = 1 } = options
  const cache = resolve(options.cache)
  await mkdir(cache, { recursive: true })
  const files = await indexCache(cache)
  const list: string[] = []
  let rendered = 0
  const count = Math.ceil(project.duration / chunk)
  const total = Math.max(0, Math.ceil((count - first) / stride))
  const micros = (frame: number) => Math.round(frame * 1e6 / project.fps)
  await parallel(total, jobs, async slot => {
    const index = first + slot * stride
    const start = index * chunk
    const end = Math.min(start + chunk, project.duration)
    const { video, sources } = scene(project, start, end)
    const hashes = new Map<string, string>()
    for (const src of sources) hashes.set(src, await hashAsset(src))
    const key = cacheKey(video, hashes, start, end, settings)
    let name: string | undefined
    for (const candidate of files.get(key) ?? []) {
      if (candidate === await chunkName(key, join(cache, candidate))) {
        name = candidate
        break
      }
    }
    if (!name) {
      if (options.join) throw new Error(`Missing or corrupt cache chunk ${index + 1} (frames ${start}..${end - 1})`)
      const temp = join(cache, randomUUID() + '.mp4')
      try {
        const { renderRange } = await import('./export.js')
        await renderRange(video, baseDir, temp, { start, end, workers, ...settings, mute: true })
        name = await chunkName(key, temp)
        await rename(temp, join(cache, name))
        rendered++
      } finally {
        await rm(temp, { force: true })
      }
    }
    // Difference of rounded endpoints avoids accumulating MP4 duration rounding.
    if (options.part === undefined) list[slot] = `file ${name}\nduration ${(micros(end) - micros(start)) / 1e6}`
  })
  if (options.part === undefined) await assemble(project, baseDir, output, options, list)
  return { hits: total - rendered, rendered, total }
}
