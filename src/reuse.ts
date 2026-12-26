import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import type { renderSegments } from './segments.js'
import type { Project } from './types.js'

type Options = Parameters<typeof renderSegments>[3]

async function digest(file: string) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest('hex')
}

async function fingerprint(project: Project, baseDir: string, chunk: number, options: Options) {
  const { workers = 1, crf = 18, preset = 'veryfast', mute = false } = options
  const sources = new Set<string>()
  // Bump the version when drawing, encoding or audio defaults change.
  const data = { version: 1, platform: process.platform, arch: process.arch, project, chunk, workers, crf, preset, mute }
  const json = JSON.stringify(data, (key, value) => {
    if (key === 'src' && typeof value === 'string') sources.add(value)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
  })
  const hash = createHash('sha256').update(json)
  for (const source of sources) hash.update(await digest(resolve(baseDir, source)))
  return hash.digest('hex')
}

// Verify the exact bytes we're about to publish. A caller can overwrite the
// resulting movie without affecting the cache or any other destination.
async function deliver(source: string, output: string, checksum?: string) {
  const directory = dirname(output)
  await mkdir(directory, { recursive: true })
  const temp = join(directory, `.vanta-${randomUUID()}.mp4`)
  try {
    await copyFile(source, temp, constants.COPYFILE_EXCL)
    if (checksum && await digest(temp) !== checksum) return false
    await rename(temp, output)
    return true
  } catch (error) {
    if (checksum && (error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  } finally {
    await rm(temp, { force: true })
  }
}

export async function renderCached(project: Project, baseDir: string, output: string, options: Options) {
  async function segments(destination = output) {
    const { renderSegments } = await import('./segments.js')
    return { ...await renderSegments(project, baseDir, destination, options), reused: false }
  }
  if (options.part !== undefined || options.join || !options.cache?.trim() || !output.trim()) return segments()
  if (extname(output).toLowerCase() !== '.mp4') throw new Error('Cached segments require MP4 output')
  const chunk = options.chunk ?? Math.max(1, Math.round(2 * project.fps))
  let key: string
  try {
    key = await fingerprint(project, baseDir, chunk, options)
  } catch (error) {
    // An unused or muted source can be absent. The segment renderer knows
    // which files are actually needed and will diagnose missing active assets.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return segments()
    throw error
  }
  const directory = resolve(options.cache, 'exports')
  await mkdir(directory, { recursive: true })
  for (const file of await readdir(directory, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.startsWith(key + '.')) continue
    const match = /^[a-f0-9]{64}\.([a-f0-9]{64})\.mp4$/.exec(file.name)
    if (match && await deliver(join(directory, file.name), output, match[1])) {
      const total = Math.ceil(project.duration / chunk)
      return { hits: total, rendered: 0, total, reused: true }
    }
  }

  const temp = join(directory, `${randomUUID()}.mp4`)
  try {
    const result = await segments(temp)
    const movie = join(directory, `${key}.${await digest(temp)}.mp4`)
    await rename(temp, movie)
    await deliver(movie, output)
    return result
  } finally {
    await rm(temp, { force: true })
  }
}
