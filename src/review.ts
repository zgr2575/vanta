import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { createCanvas } from '@napi-rs/canvas'
import { prepare } from './draw.js'
import { locator, walk } from './load.js'
import { activeClips, videoFrames, videoStream } from './media.js'
import { frameRuns } from './timeline.js'
import type { Issue, Layer, Project } from './types.js'

export function assets(project: Project) {
  const refs = [
    ...(project.fonts ?? []).map((item, i) => ({ item, path: `/fonts/${i}/src`, type: 'font' })),
    ...(project.audio ?? []).map((item, i) => ({ item, path: `/audio/${i}/src`, type: 'audio' })),
  ] as { item: { src: string }, path: string, type: string }[]
  for (const { layer, path } of walk(project.layers)) {
    if (layer.type === 'image' || layer.type === 'video') refs.push({ item: layer, path: path + '/src', type: layer.type })
  }
  return refs
}

// Layout inspection deliberately omits decoded pixels. A video therefore
// invalidates layout just like an image (cuts and keyframes, not every frame).
function layoutLayers(layers: Layer[]): Layer[] {
  return layers.map(layer => {
    if (layer.type === 'video') return { ...layer, type: 'image' }
    if (layer.type === 'group') return { ...layer, children: layoutLayers(layer.children) }
    return layer
  })
}

export async function check(project: Project, file: string, at?: number) {
  const base = dirname(file)
  const renderer = await prepare(project, base)
  const pending: Issue[] = []
  const paths = new Map<string, string>()
  const seen = new Set<string>()
  if (project.width % 2 || project.height % 2) {
    pending.push({ severity: 'warning', code: 'odd-dimension', message: 'MP4 export needs even dimensions' })
  }
  for (const { layer, path, start, end } of walk(project.layers, '/layers', 0, project.duration)) {
    paths.set(layer.id, path)
    if (start >= end) pending.push({ severity: 'warning', code: 'inactive', id: layer.id, message: 'Layer starts after its parent ends' })
  }
  for (const { item, path, type } of assets(project)) {
    if (type !== 'video' && type !== 'audio') continue
    const info = await stat(resolve(base, item.src)).catch(() => null)
    if (!info?.isFile()) pending.push({ code: 'missing-asset', severity: 'error', path, message: `Missing ${type} file: ${item.src}` })
  }
  const first = at ?? 0
  const end = at === undefined ? project.duration : at + 1
  const layout = at === undefined ? { ...project, layers: layoutLayers(project.layers) } : project
  for (const { frame } of frameRuns(layout, first, end)) {
    // Don't start a decoder just to measure layout. Drawing skips contrast on
    // top of undecoded footage. Use inspect for an exact frame with video.
    for (const issue of renderer.draw(frame, undefined, true).issues) {
      const key = JSON.stringify([issue.code, issue.id, issue.path])
      if (seen.has(key)) continue
      seen.add(key)
      pending.push(issue)
    }
  }
  const locate = pending.length && extname(file) === '.json' ? locator(await readFile(file, 'utf8')) : undefined
  const issues = pending.map(issue => {
    const path = issue.path ?? (issue.id && paths.get(issue.id)) ?? ''
    return { ...issue, file, path, ...locate?.(path) }
  })
  const errors = issues.filter(issue => issue.severity === 'error').length
  return { framesChecked: end - first, errors, warnings: issues.length - errors, issues }
}

export async function inspect(project: Project, base: string, frame: number) {
  const renderer = await prepare(project, base)
  const { bounds, issues } = renderer.draw(frame, await videoFrames(project, base, frame), true)
  return { frame, seconds: frame / project.fps, width: project.width, height: project.height, layers: bounds, issues }
}

export async function still(project: Project, base: string, frame: number) {
  const renderer = await prepare(project, base)
  return renderer.draw(frame, await videoFrames(project, base, frame)).canvas.encode('png', { compressionLevel: 3 })
}

export async function sheet(project: Project, base: string, count = 9, start?: number) {
  if (!Number.isInteger(count) || count < 1 || count > 64) throw new Error('Expected --count from 1 to 64')
  if (start !== undefined && (!Number.isInteger(start) || start < 0 || start >= project.duration)) {
    throw new RangeError('Expected a strip start inside the project')
  }
  count = Math.min(project.duration - (start ?? 0), count)
  const renderer = await prepare(project, base)
  const scale = Math.min(384 / project.width, 384 / project.height)
  const w = Math.max(1, Math.round(project.width * scale))
  const h = Math.max(1, Math.round(project.height * scale))
  const cols = Math.ceil(Math.sqrt(count))
  const board = createCanvas(cols * (w + 8) + 8, Math.ceil(count / cols) * (h + 32) + 8)
  const ctx = board.getContext('2d')
  ctx.fillStyle = '#101216'
  ctx.fillRect(0, 0, board.width, board.height)
  ctx.fillStyle = '#e0e2df'
  ctx.font = '13px monospace'
  const frames = Array.from({ length: count }, (_, i) =>
    start === undefined ? Math.round(i * (project.duration - 1) / Math.max(1, count - 1)) : start + i)
  function paint(i: number, videos?: Awaited<ReturnType<typeof videoFrames>>) {
    const frame = frames[i]
    const { canvas } = renderer.draw(frame, videos)
    const x = 8 + (i % cols) * (w + 8)
    const y = 8 + Math.floor(i / cols) * (h + 32)
    ctx.drawImage(canvas, x, y, w, h)
    ctx.fillText(`#${frame}    ${(frame / project.fps).toFixed(2)}s`, x, y + h + 18, w)
  }
  const first = frames[0]
  const end = frames.at(-1)! + 1
  if (!activeClips(project, first, end).length) {
    for (let i = 0; i < count; i++) paint(i)
  } else if (count > 1 && (end - first - 1) / (count - 1) <= Math.max(1, 2 * project.fps)) {
    // Ask FFmpeg for just the sampled frames. Each clip is opened once and
    // each frame is painted before its decoder reuses the backing canvas.
    let i = 0
    for await (const videos of videoStream(project, base, first, end, frames)) paint(i++, videos)
  } else {
    // A sheet of a long movie can have minutes between samples. Seek to each
    // one explicitly instead of decoding the entire movie for a few stills.
    for (let i = 0; i < count; i++) paint(i, await videoFrames(project, base, frames[i]))
  }
  return board.encode('png', { compressionLevel: 3 })
}

function index(project: Project) {
  return new Map([...walk(project.layers)].map(({ layer, path }) => {
    const props = layer.type === 'group' ? { ...layer, children: undefined } : layer
    return [layer.id, { path, ...props }] as const
  }))
}

function changedFields(a: object, b: object) {
  const fields = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...fields].filter(key => !isDeepStrictEqual(Reflect.get(a, key), Reflect.get(b, key)))
}

/** Compare the authored data by stable id. Array paths also capture changes in paint order. */
export function diff(before: Project, after: Project) {
  const a = index(before)
  const b = index(after)
  const changed = []
  for (const [id, layer] of a) {
    const next = b.get(id)
    if (!next) continue
    const fields = changedFields(layer, next)
    if (fields.length) changed.push({ id, fields })
  }
  return {
    project: changedFields({ ...before, layers: undefined }, { ...after, layers: undefined }),
    added: [...b.keys()].filter(id => !a.has(id)),
    removed: [...a.keys()].filter(id => !b.has(id)),
    changed,
  }
}
