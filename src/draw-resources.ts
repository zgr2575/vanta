import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas'
import type { Issue, Layer, Project } from './types.js'

export async function loadResources(project: Project, baseDir: string) {
  const issues: Issue[] = []
  const fonts = new Map<string, string>()
  const images = new Map<string, Image>()
  const swatch = createCanvas(1, 1).getContext('2d')

  // Invalid CSS assignments leave the previous fillStyle in place. Try two
  // starting colors so that valid black and white are accepted too.
  function checkColor(value: string | undefined, path: string, id?: string) {
    if (value === undefined) return
    swatch.fillStyle = '#000'
    swatch.fillStyle = value
    if (swatch.fillStyle !== '#000000') return
    swatch.fillStyle = '#fff'
    swatch.fillStyle = value
    if (swatch.fillStyle === '#ffffff') {
      issues.push({ severity: 'error', code: 'invalid-color', path, id, message: `Invalid color "${value}"` })
    }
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
      if (layer.type === 'rect' || layer.type === 'ellipse') {
        checkColor(layer.fill, path + '/fill', layer.id)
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
  return { issues, fonts, images, swatch }
}
