import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createCanvas, GlobalFonts, loadImage, Path2D, type Image } from '@napi-rs/canvas'
import type { Issue, Layer, Project } from './types.js'

function geometry(d: string) {
  if (!/^\s*[Mm][\d\s+.,eEaAcChHlLmMqQsStTvVzZ-]+$/.test(d)) return
  const source = new Path2D(d)
  const [x, y, right, bottom] = source.computeTightBounds()
  if (![x, y, right, bottom].every(Number.isFinite) || (right === x && bottom === y)) return
  const path = new Path2D()
  path.addPath(source, { e: -x, f: -y })
  // Horizontal and vertical strokes have a zero extent along one axis.
  return { path, x, y, width: right - x || 1, height: bottom - y || 1 }
}

export type Geometry = NonNullable<ReturnType<typeof geometry>>

// Path2D accepts the valid prefix of an incomplete path. Verify every command
// before clipping so a broken last segment cannot silently expose footage.
function maskPath(data: string) {
  const d = data.trim()
  if (!/^[Mm]/.test(d)) return
  const arity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, C: 6, S: 4, T: 2, A: 7, Z: 0 }
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/y
  const flag = /[01]/y
  const space = /\s*/y
  let at = 0
  function skipSpace() {
    space.lastIndex = at
    space.test(d)
    at = space.lastIndex
  }
  let command = ''
  while (at < d.length) {
    const next = d[at].toUpperCase()
    const explicit = next in arity
    if (explicit) {
      command = next
      at++
      skipSpace()
    } else if (command === 'Z') return
    for (let i = 0; i < arity[command]; i++) {
      if ((!explicit || i) && d[at] === ',') {
        at++
        skipSpace()
      }
      const token = command === 'A' && (i === 3 || i === 4) ? flag : number
      token.lastIndex = at
      const value = token.exec(d)
      if (!value || !Number.isFinite(Number(value[0]))) return
      at = token.lastIndex
      skipSpace()
    }
  }
  const path = new Path2D(d)
  const [x, y, right, bottom] = new Path2D(path).simplify().computeTightBounds()
  if (right > x && bottom > y && [x, y, right, bottom].every(Number.isFinite)) return path
}

export async function loadResources(project: Project, baseDir: string) {
  const issues: Issue[] = []
  const fonts = new Map<string, string>()
  const images = new Map<string, Image>()
  const paths = new Map<string, Geometry>()
  const masks = new Map<string, Path2D>()
  const swatch = createCanvas(1, 1).getContext('2d')
  const validColors = new Set<string>()

  // Invalid CSS assignments leave the previous fillStyle in place. Try two
  // starting colors so that valid black and white are accepted too.
  function checkColor(value: string | undefined, path: string, id?: string) {
    if (value === undefined || validColors.has(value)) return
    swatch.fillStyle = '#000'
    swatch.fillStyle = value
    if (swatch.fillStyle === '#000000') {
      swatch.fillStyle = '#fff'
      swatch.fillStyle = value
      if (swatch.fillStyle === '#ffffff') {
        issues.push({ severity: 'error', code: 'invalid-color', path, id, message: `Invalid color "${value}"` })
        return
      }
    }
    validColors.add(value)
  }

  checkColor(project.background, '/background')
  for (const [index, { family, src }] of (project.fonts ?? []).entries()) {
    try {
      const bytes = await readFile(resolve(baseDir, src))
      // Skia's registry is process-wide. Two projects may call different files
      // by the same family name, even during a single preview session.
      const alias = 'Vanta' + createHash('sha256').update(bytes).digest('hex')
      if (!GlobalFonts.has(alias) && !GlobalFonts.register(bytes, alias)) throw new Error('Invalid font')
      fonts.set(family, alias)
    } catch (error) {
      issues.push({
        severity: 'error', code: 'font-load', path: `/fonts/${index}/src`,
        message: `Cannot load font "${family}" from "${src}": ${error}`,
      })
    }
  }

  async function preload(layers: Layer[], parent: string) {
    for (const [index, layer] of layers.entries()) {
      const path = parent + '/' + index
      if (layer.type === 'group') {
        if (layer.clipPath !== undefined && !masks.has(layer.clipPath)) {
          const mask = maskPath(layer.clipPath)
          if (mask) masks.set(layer.clipPath, mask)
          else issues.push({
            severity: 'error', code: 'invalid-clip-path', id: layer.id, path: path + '/clipPath',
            message: `Expected an SVG path enclosing an area for "${layer.id}"`,
          })
        }
        await preload(layer.children, path + '/children')
      }
      if (layer.type === 'text') checkColor(layer.color, path + '/color', layer.id)
      if ('shadow' in layer) checkColor(layer.shadow?.color, path + '/shadow/color', layer.id)
      if (layer.type === 'path' && !paths.has(layer.d)) {
        const shape = geometry(layer.d)
        if (shape) paths.set(layer.d, shape)
        else issues.push({
          severity: 'error', code: 'invalid-path', id: layer.id, path: path + '/d',
          message: `Expected a drawable SVG path for "${layer.id}"`,
        })
      }
      if (layer.type === 'rect' || layer.type === 'ellipse' || layer.type === 'path') {
        if (typeof layer.fill === 'object') {
          layer.fill.stops.forEach(([, color], i) => checkColor(color, path + '/fill/stops/' + i + '/1', layer.id))
        } else checkColor(layer.fill, path + '/fill', layer.id)
        checkColor(layer.stroke, path + '/stroke', layer.id)
      }
      if (layer.type !== 'image' || images.has(layer.src)) continue
      try {
        const image = await loadImage(await readFile(resolve(baseDir, layer.src)))
        if (!image.width || !image.height) throw new Error('Empty image')
        images.set(layer.src, image)
      } catch (error) {
        issues.push({
          severity: 'error', code: 'image-load', id: layer.id, path: path + '/src',
          message: `Cannot load image "${layer.src}": ${error}`,
        })
      }
    }
  }
  await preload(project.layers, '/layers')
  return { issues, fonts, images, paths, masks, swatch }
}
