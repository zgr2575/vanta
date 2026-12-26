import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { loadResources } from './draw-resources.js'
import { renderRange } from './export.js'
import { validateProject, walk } from './load.js'
import { assets } from './review.js'
import { renderSegments } from './segments.js'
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
  const images = new Set<string>()
  for (const row of rows) {
    try {
      const scene = apply(project, row)
      validateProject(scene)
      for (const { item } of assets(scene)) await protect(resolve(baseDir, item.src))

      // Validate paint and decode each distinct image and font only once.
      const layers: Layer[] = []
      for (const { layer } of walk(scene.layers)) {
        if (layer.type === 'group') {
          if (layer.shadow) layers.push({ ...layer, children: [] })
          continue
        }
        if (layer.type === 'image') {
          if (images.has(layer.src)) continue
          images.add(layer.src)
        }
        layers.push(layer)
      }
      const { issues } = await loadResources({ ...scene, layers, fonts: variants.length ? [] : scene.fonts }, baseDir)
      if (issues.length) throw new Error(issues[0].message)

      const after = windows(scene)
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
      variants.push({
        name: row.name, output: resolve(outputDir, row.name + '.mp4'), layers: changes,
        intervals: merge(spans), segments: undefined as Awaited<ReturnType<typeof renderSegments>> | undefined,
      })
    } catch (error) {
      throw new Error(`${row.name}: ${error instanceof Error ? error.message : error}`, { cause: error })
    }
  }

  if (!dryRun) {
    for (const [i, variant] of variants.entries()) {
      const scene = apply(project, rows[i])
      if (cache) variant.segments = await renderSegments(scene, baseDir, variant.output, { cache, workers })
      else await renderRange(scene, baseDir, variant.output, { workers })
    }
  }
  return { dryRun, variants }
}
