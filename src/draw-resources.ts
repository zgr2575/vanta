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

export async function loadResources(project: Project, baseDir: string) {
  const issues: Issue[] = []
  const fonts = new Map<string, string>()
  const images = new Map<string, Image>()
  const paths = new Map<string, Geometry>()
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
      if (layer.type === 'group') await preload(layer.children, path + '/children')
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
  return { issues, fonts, images, paths, swatch }
}
