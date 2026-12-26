import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, readFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { loadResources } from './draw-resources.js'
import { renderRange } from './export.js'
import { validateProject, walk } from './load.js'
import { renderCached } from './reuse.js'
import { assets } from './review.js'
import { timeline } from './timeline.js'
import type { Layer, Project } from './types.js'

export interface BatchOptions {
  dryRun?: boolean
  cache?: string
  workers?: number
}

type Interval = { start: number, end: number }
type Patch = Record<string, unknown>
interface Variant {
  name: string
  overrides: Map<string, Patch>
}

function object(value: unknown): value is Patch {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

async function readVariants(file: string, ids: Set<string>): Promise<Variant[]> {
  if ((await stat(file)).size > 8 * 1024 * 1024) throw new Error('Variants JSON exceeds 8 MiB')
  const rows: unknown = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''), (key, value) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error(`Reserved key "${key}"`)
    return value
  })
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw new Error('Expected an array of 1 to 1000 variants')

  const names = new Set<string>()
  return rows.map((row, index) => {
    if (!object(row) || !object(row.overrides) || Object.keys(row).length !== 2) {
      throw new Error(`Variant ${index + 1} must contain name and overrides`)
    }
    const { name } = row
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(name) ||
        /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name)) throw new Error(`Unsafe name for variant ${index + 1}`)
    if (names.has(name.toLowerCase())) throw new Error(`Duplicate variant "${name}"`)
    names.add(name.toLowerCase())
    const overrides = new Map<string, Patch>()
    for (const [id, patch] of Object.entries(row.overrides)) {
      if (!ids.has(id)) throw new Error(`${name}: unknown layer "${id}"`)
      if (!object(patch)) throw new Error(`${name}: expected an object for layer "${id}"`)
      for (const key of ['type', 'id', 'children']) {
        if (Object.hasOwn(patch, key)) throw new Error(`${name}: cannot override ${id}.${key}`)
      }
      overrides.set(id, patch)
    }
    return { name, overrides }
  })
}

function apply(project: Project, { overrides }: Variant) {
  function update(layers: Layer[]): Layer[] {
    return layers.map(layer => {
      const patch = overrides.get(layer.id)
      const node = layer.type === 'group' ? { ...layer, children: update(layer.children) } : layer
      return patch ? { ...node, ...patch } : node
    })
  }
  return { ...project, layers: update(project.layers) }
}

function windows(project: Project) {
  const spans = new Map<string, Interval>()
  for (const { layer, start, end } of timeline(project.layers, 0, project.duration)) {
    spans.set(layer.id, { start, end })
  }
  return spans
}

function merge(spans: Interval[]) {
  const intervals: Interval[] = []
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    const last = intervals.at(-1)
    if (last && last.end >= span.start) last.end = Math.max(last.end, span.end)
    else intervals.push({ ...span })
  }
  return intervals
}

async function identity(path: string) {
  try {
    const info = await stat(path, { bigint: true })
    if (!info.isFile()) throw new Error(`Expected a file: ${path}`)
    return info.dev + '/' + info.ino
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

// Publish with a rename, like a render, so a failed copy leaves the old file.
async function duplicate(source: string, output: string) {
  const temp = join(dirname(output), `.vanta-${randomUUID()}.mp4`)
  try {
    await copyFile(source, temp, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
    await rename(temp, output)
  } finally {
    await rm(temp, { force: true })
  }
}

/** Preflight the whole list, then materialize one project at a time. */
export async function batch(project: Project, baseDir: string, variantsFile: string, outputDir: string,
  { cache, workers = 1, dryRun = false }: BatchOptions = {}) {
  validateProject(project)
  if (!outputDir?.trim()) throw new Error('Specify an output directory with -o')
  if (cache !== undefined && !cache.trim()) throw new Error('Expected a --cache directory')
  if (!Number.isInteger(workers) || workers < 1 || workers > 32) throw new Error('Expected 1 to 32 workers')
  if (project.width % 2 || project.height % 2) throw new Error('MP4 requires even width and height')

  const original = new Map([...walk(project.layers)].map(({ layer }) => [layer.id, layer]))
  const before = windows(project)
  const rows = await readVariants(variantsFile, new Set(original.keys()))
  const targets = new Set<string>()
  for (const { name } of rows) {
    const path = resolve(outputDir, name + '.mp4')
    targets.add(path)
    const existing = await identity(path)
    if (existing) targets.add(existing)
  }

  // Compare every output with every input, including assets introduced by a
  // later variant. File identity also catches aliases and case differences.
  const checked = new Map<string, boolean>()
  async function protect(path: string, required = true) {
    if (!checked.has(path)) {
      const key = await identity(path)
      if (targets.has(path) || (key && targets.has(key))) throw new Error(`Output would overwrite an input: ${path}`)
      checked.set(path, !!key)
    }
    if (required && !checked.get(path)) throw new Error(`Missing asset: ${path}`)
  }
  await protect(resolve(variantsFile))
  for (const { item } of assets(project)) await protect(resolve(baseDir, item.src), false)

  const variants = []
  const keys: string[] = []
  const images = new Set<string>()
  // The template passed schema validation above. Its layers are checked for
  // resources once, by the first variant that leaves them unmodified: a
  // placeholder replaced in every variant doesn't have to exist.
  let unchecked = [...original.values()]
  for (const row of rows) {
    try {
      const patched = [...row.overrides].map(([id, patch]) => {
        const layer = original.get(id)!
        return { ...layer, ...(layer.type === 'group' ? { children: [] } : {}), ...patch } as Layer
      })
      try {
        validateProject({ ...project, layers: patched })
      } catch (error) {
        // Validate in place to report the layer's path in the full project.
        validateProject(apply(project, row))
        throw error
      }

      const candidates = [...unchecked.filter(({ id }) => !row.overrides.has(id)), ...patched]
      unchecked = unchecked.filter(({ id }) => row.overrides.has(id))
      const first = !variants.length
      const layers: Layer[] = []
      for (const layer of candidates) {
        if (layer.type === 'group') {
          if (layer.shadow) layers.push({ ...layer, children: [] })
          continue
        }
        if (layer.type === 'image' || layer.type === 'video') await protect(resolve(baseDir, layer.src))
        if (layer.type === 'image') {
          if (images.has(layer.src)) continue
          images.add(layer.src)
        }
        layers.push(layer)
      }
      if (first) for (const { item } of assets({ ...project, layers: [] })) await protect(resolve(baseDir, item.src))
      if (first || layers.length) {
        const { issues } = await loadResources({ ...project, layers, fonts: first ? project.fonts : [] }, baseDir)
        if (issues.length) throw new Error(issues[0].message)
      }

      const retimed = [...row.overrides.values()].some(patch => 'start' in patch || 'duration' in patch)
      const after = retimed ? windows(apply(project, row)) : before
      const spans: Interval[] = []
      const changes = []
      for (const [id, patch] of row.overrides) {
        const fields = Object.keys(patch).filter(key => !isDeepStrictEqual(Reflect.get(original.get(id)!, key), patch[key]))
        if (!fields.length) continue
        const old = before.get(id)
        const current = after.get(id)
        changes.push({ id, fields, before: old ?? null, after: current ?? null })
        if (old && current && old.start === current.start && fields.length === 1 && fields[0] === 'duration') {
          if (old.end !== current.end) spans.push({ start: Math.min(old.end, current.end), end: Math.max(old.end, current.end) })
        } else {
          if (old) spans.push(old)
          if (current) spans.push(current)
        }
      }
      // Every variant shares a template, so equal changes mean equal movies.
      keys.push(JSON.stringify(changes.map(({ id, fields }) =>
        [id, fields.toSorted().map(key => [key, row.overrides.get(id)![key]])]).sort(([a], [b]) => a < b ? -1 : 1)))
      variants.push({
        name: row.name, output: resolve(outputDir, row.name + '.mp4'), layers: changes,
        intervals: merge(spans), segments: undefined as Awaited<ReturnType<typeof renderCached>> | undefined,
      })
    } catch (error) {
      throw new Error(`${row.name}: ${error instanceof Error ? error.message : error}`, { cause: error })
    }
  }

  if (!dryRun) {
    const finished = new Map<string, string>()
    for (const [i, variant] of variants.entries()) {
      const source = finished.get(keys[i])
      if (cache) {
        variant.segments = await renderCached(apply(project, rows[i]), baseDir, variant.output, { cache, workers })
      } else if (source) {
        await duplicate(source, variant.output)
      } else {
        await renderRange(apply(project, rows[i]), baseDir, variant.output, { workers })
        finished.set(keys[i], variant.output)
      }
    }
  }
  return { dryRun, variants }
}
