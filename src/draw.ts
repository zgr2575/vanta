import { createCanvas, Path2D, PathOp } from '@napi-rs/canvas'
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas'
import { loadResources, type Geometry } from './draw-resources.js'
import { sample as sampleTS } from './time.js'
import { motionSampler, nativeMotionAvailable } from './native-motion.js'
import { nativeFallback, recordNative } from './native.js'
import { createTypesetter } from './typography.js'
import { displayList } from './display-list.js'
import { walk } from './load.js'
import { MeshError, prepareMesh, projectMesh, type Solid } from './mesh.js'
import type { Bounds, Fill, Layer, Mesh, Path, Picture, Project, Shadow, Shape } from './types.js'

type Box = Pick<Bounds, 'x' | 'y' | 'width' | 'height'>
type Clip = Box & { mask?: Path2D }
type Source = Canvas | Image

function screenBox(ctx: SKRSContext2D, width: number, height: number, left = 0): Box {
  const { a, b, c, d, e, f } = ctx.getTransform()
  return {
    x: e + a * left + Math.min(0, a * width) + Math.min(0, c * height),
    y: f + b * left + Math.min(0, b * width) + Math.min(0, d * height),
    width: Math.abs(a * width) + Math.abs(c * height),
    height: Math.abs(b * width) + Math.abs(d * height),
  }
}

function intersection(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x, y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

// Inspection uses the same mask as Skia. Boolean operations mutate their
// receiver, so only operate on a fresh path projected into frame coordinates.
function intersectPath(ctx: SKRSContext2D, clip: Clip, local: Path2D): Clip {
  const mask = new Path2D()
  mask.addPath(local, ctx.getTransform())
  if (clip.mask) mask.op(clip.mask, PathOp.Intersect)
  const [x, y, right, bottom] = mask.computeTightBounds()
  return { ...intersection(clip, { x, y, width: right - x, height: bottom - y }), mask }
}

function visibleBox(ctx: SKRSContext2D, clip: Clip, box: Box, w: number, h: number, left = 0): Box {
  if (!clip.mask) return intersection(box, clip)
  const rect = new Path2D()
  rect.rect(left, 0, w, h)
  return intersectPath(ctx, clip, rect)
}

function paintStyle(ctx: SKRSContext2D, fill: Fill, w: number, h: number) {
  if (typeof fill === 'string') return fill
  const angle = (fill.angle ?? 0) * Math.PI / 180
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  // Project the box onto the gradient axis so both end colors meet a corner.
  const r = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
  const gradient = ctx.createLinearGradient(w / 2 - r * dx, h / 2 - r * dy, w / 2 + r * dx, h / 2 + r * dy)
  for (const [at, color] of fill.stops) gradient.addColorStop(at, color)
  return gradient
}

function setShadow(ctx: SKRSContext2D, shadow: Shadow) {
  ctx.shadowColor = shadow.color
  ctx.shadowOffsetX = shadow.x ?? 0
  ctx.shadowOffsetY = shadow.y ?? 0
  ctx.shadowBlur = shadow.blur ?? 0
}

function vector(ctx: SKRSContext2D, layer: Path, source: Geometry, w: number, h: number, time: number, sample: typeof sampleTS) {
  let path = source.path
  if (w !== source.width || h !== source.height) {
    path = new Path2D()
    path.addPath(source.path, { a: w / source.width, d: h / source.height })
  }
  if (layer.fill || !layer.stroke) {
    ctx.fillStyle = paintStyle(ctx, layer.fill ?? '#000', w, h)
    ctx.fill(path, layer.fillRule ?? 'nonzero')
  }
  const progress = sample(layer.strokeProgress, time, 1)
  const width = sample(layer.strokeWidth, time, 1)
  if (!layer.stroke || progress <= 0 || width <= 0) return
  ctx.lineWidth = width
  ctx.lineCap = layer.lineCap ?? 'butt'
  ctx.lineJoin = layer.lineJoin ?? 'miter'
  ctx.strokeStyle = layer.stroke
  // PathKit's trim mutates its receiver. Never trim the cached geometry.
  ctx.stroke(progress < 1 ? new Path2D(path).trim(0, progress) : path)
}

function mesh(ctx: SKRSContext2D, layer: Mesh, solid: Solid, w: number, h: number, time: number, sample: typeof sampleTS) {
  const faces = projectMesh(layer, solid, w, h, time, sample)
  function outline(points: [number, number][]) {
    for (const [i, [x, y]] of points.entries()) i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
    ctx.closePath()
  }
  const { a, b } = ctx.getTransform()
  ctx.lineJoin = 'round'
  for (const { points, fill } of faces) {
    ctx.beginPath()
    outline(points)
    ctx.fillStyle = paintStyle(ctx, fill, w, h)
    ctx.fill()
    // Anti-aliased neighbors leave a faint gap. Cover it with a hairline.
    if (solid.opaque && faces.length > 1) {
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = 0.75 / Math.hypot(a, b)
      ctx.stroke()
    }
  }
  const lineWidth = sample(layer.strokeWidth, time, 1)
  if (!layer.stroke || lineWidth <= 0) return
  // One path, so a translucent stroke does not double up on shared edges.
  ctx.beginPath()
  for (const { points } of faces) outline(points)
  ctx.strokeStyle = layer.stroke
  ctx.lineWidth = lineWidth
  ctx.stroke()
}

function shape(ctx: SKRSContext2D, layer: Shape, w: number, h: number, time: number, sample: typeof sampleTS) {
  ctx.fillStyle = paintStyle(ctx, layer.fill, w, h)
  const radius = Math.max(0, Math.min(w / 2, h / 2, sample(layer.radius, time)))
  if (layer.type === 'rect' && !radius && !layer.stroke) {
    ctx.fillRect(0, 0, w, h)
    return
  }
  ctx.beginPath()
  if (layer.type === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI)
  else ctx.roundRect(0, 0, w, h, radius)
  ctx.fill()
  const lineWidth = sample(layer.strokeWidth, time, 1)
  if (layer.stroke && lineWidth > 0) {
    ctx.strokeStyle = layer.stroke
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
}

function picture(ctx: SKRSContext2D, src: Source, fit: Picture['fit'], w: number, h: number) {
  const sw = src.width
  const sh = src.height
  if (fit === 'stretch' || sw * h === sh * w) {
    ctx.drawImage(src, 0, 0, w, h)
  } else if (fit === 'contain') {
    const ratio = Math.min(w / sw, h / sh)
    ctx.drawImage(src, (w - sw * ratio) / 2, (h - sh * ratio) / 2, sw * ratio, sh * ratio)
  } else {
    const ratio = Math.max(w / sw, h / sh)
    ctx.drawImage(src, (sw - w / ratio) / 2, (sh - h / ratio) / 2, w / ratio, h / ratio, 0, 0, w, h)
  }
}

function luminance(rgb: Uint8ClampedArray) {
  function linear(value: number) {
    value /= 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2])
}

// Composite the actual CSS color over the center of the visible text box.
// The sample is a hint for reviews, not a guarantee for textured backdrops.
function contrast(ctx: SKRSContext2D, swatch: SKRSContext2D, box: Box, color: string) {
  const x = Math.floor(box.x + box.width / 2)
  const y = Math.floor(box.y + box.height / 2)
  const bg = ctx.getImageData(x, y, 1, 1)
  if (bg.data[3] < 255) return Infinity
  swatch.putImageData(bg, 0, 0)
  swatch.fillStyle = color
  swatch.fillRect(0, 0, 1, 1)
  const a = luminance(bg.data)
  const b = luminance(swatch.getImageData(0, 0, 1, 1).data)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Load local resources once. Each draw reuses the same canvas, so copy pixels
 * before drawing another frame if you need to retain them. */
export async function prepare(project: Project, baseDir: string) {
  const { issues, fonts, images, paths, masks, swatch } = await loadResources(project, baseDir)
  const meshes = new Map<string, Solid>()
  for (const { layer, path } of walk(project.layers)) {
    if (layer.type !== 'mesh') continue
    try {
      meshes.set(layer.id, prepareMesh(layer, swatch))
    } catch (error) {
      if (!(error instanceof MeshError)) throw error
      const { code, field, message } = error
      issues.push({ severity: 'error', code, id: layer.id, path: path + '/' + field, message })
    }
  }
  function surface() {
    const ctx = createCanvas(project.width, project.height).getContext('2d')
    ctx.lang = 'en'
    return ctx
  }
  const surfaces = [surface()]
  const motion = motionSampler(project)
  if (motion) recordNative('motion')
  else if (process.env.VANTA_NATIVE_MOTION === '1' && nativeMotionAvailable()) {
    nativeFallback('motion', 'keyframe workload outside the Rust batch limits')
  }
  const sample = motion?.sample ?? sampleTS
  const typeset = createTypesetter(fonts)
  // Keep at most 48 MiB of extra backing stores, even when a long project
  // contains hundreds of distinct sections.
  const slots = Math.min(4, Math.floor((48 * 1024 ** 2) / (project.width * project.height * 4)))
  const visibleLayers = displayList(project.layers, slots)
  const invalidColors = new Set(issues.filter(issue => issue.code === 'invalid-color').map(issue => issue.id))
  const viewport = { x: 0, y: 0, width: project.width, height: project.height }

  function draw(frame: number, videos?: Map<string, Source>, inspect = false) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= project.duration) {
      throw new RangeError(`Frame ${frame} is outside [0, ${project.duration})`)
    }
    if (!inspect && issues.length) throw new Error(issues[0].message)
    motion?.beginFrame(frame)
    const bounds: Bounds[] = []
    const diagnostics = [...issues]
    const unresolved: Box[] = []
    const root = surfaces[0]
    root.clearRect(0, 0, project.width, project.height)
    if (project.background !== 'transparent') {
      root.fillStyle = project.background ?? '#000'
      root.fillRect(0, 0, project.width, project.height)
    }

    function paintList(list: Layer[], t: number, w: number, h: number, clip: Clip, depth: number,
      opacity: number, ctx: SKRSContext2D) {
      for (const item of inspect || ctx !== surfaces[depth] ? list : visibleLayers(list, t)) {
        // Untransformed chart bars can use the root coordinate system
        // directly without saving and restoring canvas state for each bar.
        if (!inspect && list === project.layers && item.type === 'rect' && typeof item.fill === 'string'
          && !item.stroke && !item.radius && !item.shadow && !item.rotation
          && item.scale === undefined && item.opacity === undefined) {
          const local = t - (item.start ?? 0)
          if (local < 0 || local >= (item.duration ?? Infinity)) continue
          const width = sample(item.width, local, w)
          const height = sample(item.height, local, h)
          if (width > 0 && height > 0) {
            ctx.fillStyle = item.fill
            ctx.fillRect(sample(item.x, local), sample(item.y, local), width, height)
          }
          continue
        }
        if (item.type !== 'recording') {
          paint(item, t, w, h, clip, depth, opacity, ctx)
          continue
        }
        // Record in device coordinates. Replaying the vector operations keeps
        // anti-aliasing and source-over blending intact, unlike a bitmap cache.
        if (item.canvas === undefined) {
          const matrix = ctx.getTransform()
          // Reconstructing a rotated or fractional ancestor matrix changes
          // Skia's rounding at anti-aliased edges. Paint those runs directly.
          if (matrix.b || matrix.c || ![matrix.a, matrix.d, matrix.e, matrix.f].every(Number.isInteger)) {
            item.canvas = null
          } else {
            const recorder = surface()
            recorder.setTransform(matrix)
            for (const layer of item.layers) paint(layer, t, w, h, clip, depth, opacity, recorder)
            item.canvas = recorder.canvas
          }
        }
        if (!item.canvas) {
          for (const layer of item.layers) paint(layer, t, w, h, clip, depth, opacity, ctx)
          continue
        }
        ctx.save()
        ctx.resetTransform()
        ctx.drawCanvas(item.canvas, 0, 0)
        ctx.restore()
      }
    }

    function paint(layer: Layer, parentTime: number, parentWidth: number, parentHeight: number,
      clip: Clip, depth: number, inheritedOpacity: number, ctx: SKRSContext2D) {
      const t = parentTime - (layer.start ?? 0)
      if (t < 0 || t >= (layer.duration ?? Infinity)) return
      // addColorStop throws for invalid CSS. Inspection still needs to return
      // the precise stop location collected during resource loading.
      if (inspect && invalidColors.has(layer.id)) return
      const alpha = Math.min(1, sample(layer.opacity, t, 1))
      const scale = sample(layer.scale, t, 1)
      if (alpha <= 0 || scale === 0) return
      const width = layer.width === undefined ? undefined : sample(layer.width, t)
      const fontSize = layer.type === 'text' ? sample(layer.fontSize, t, 32) : 0
      if (layer.type === 'text' && fontSize <= 0) return

      ctx.save()
      try {
        const layout = layer.type === 'text' ? typeset(ctx, layer, fontSize, width) : undefined
        const geometry = layer.type === 'path' ? paths.get(layer.d) : undefined
        if (layer.type === 'path' && !geometry) return
        const solid = layer.type === 'mesh' ? meshes.get(layer.id) : undefined
        if (layer.type === 'mesh' && !solid) return
        const w = width ?? geometry?.width ?? layout?.width ?? parentWidth
        const h = sample(layer.height, t, geometry?.height ?? layout?.height ?? parentHeight)
        if (w <= 0 || h <= 0) return
        const angle = sample(layer.rotation, t)
        const x = sample(layer.x, t, geometry?.x)
        const y = sample(layer.y, t, geometry?.y)
        if (x || y) ctx.translate(x, y)
        if (angle || scale !== 1) {
          ctx.translate(w / 2, h / 2)
          if (angle) ctx.rotate(angle * Math.PI / 180)
          if (scale !== 1) ctx.scale(scale, scale)
          ctx.translate(-w / 2, -h / 2)
        }
        if (alpha < 1) ctx.globalAlpha = alpha
        const opacity = inheritedOpacity * alpha

        if (inspect) {
          const { id, type } = layer
          const box = screenBox(ctx, w, h)
          const visible = visibleBox(ctx, clip, box, w, h)
          bounds.push({ id, type, ...box, opacity, text: layer.type === 'text' ? layer.text : undefined })
          function warn(code: string, message: string) {
            diagnostics.push({ severity: 'warning', id, frame, code, message })
          }
          if (!visible.width || !visible.height) warn('offscreen', 'Layer is outside its visible area')
          if (layer.type === 'video' && !videos?.has(id)) unresolved.push(visible)
          if (layer.type === 'text' && layout) {
            const space = w - layout.width
            const left = layer.align === 'center' ? space / 2 : layer.align === 'right' ? space : 0
            const textBox = screenBox(ctx, layout.width, layout.height, left)
            const textArea = visibleBox(ctx, clip, textBox, layout.width, layout.height, left)
            if (layout.width > w + 0.01 || layout.height > h + 0.01) {
              warn('text-overflow', `Text needs ${Math.ceil(layout.width)} × ${Math.ceil(layout.height)} px`)
            } else if (visible.width && visible.height &&
              (textBox.width - textArea.width > 0.5 || textBox.height - textArea.height > 0.5)) {
              warn('text-overflow', 'Text extends past the frame or a clipping group')
            }
            if (textArea.width && textArea.height && !unresolved.some(video => {
              const overlap = intersection(textArea, video)
              return overlap.width && overlap.height
            })) {
              const ratio = contrast(ctx, swatch, textArea, layer.color ?? '#fff')
              if (ratio < (fontSize >= 24 ? 3 : 4.5)) warn('low-contrast', `Sampled text contrast is ${ratio.toFixed(2)}:1`)
            }
          }
        }

        // Paint overlapping parts at full opacity, then fade the result once.
        function isolate(paintParts: (buffer: SKRSContext2D) => void) {
          const buffer = surfaces[depth + 1] ??= surface()
          buffer.resetTransform()
          buffer.clearRect(0, 0, project.width, project.height)
          buffer.save()
          buffer.setTransform(ctx.getTransform())
          paintParts(buffer)
          buffer.restore()
          ctx.resetTransform()
        }

        switch (layer.type) {
          case 'group':
            if (layer.clip || layer.clipRadius !== undefined) {
              const radius = Math.max(0, Math.min(w / 2, h / 2, sample(layer.clipRadius, t)))
              const box = new Path2D()
              if (radius) box.roundRect(0, 0, w, h, radius)
              else box.rect(0, 0, w, h)
              ctx.clip(box)
              if (inspect) clip = intersectPath(ctx, clip, box)
            }
            if (layer.clipPath !== undefined) {
              const path = masks.get(layer.clipPath)
              if (!path) return
              ctx.clip(path)
              if (inspect) clip = intersectPath(ctx, clip, path)
            }
            if (alpha === 1 && !layer.shadow) {
              paintList(layer.children, t, w, h, clip, depth, opacity, ctx)
            } else {
              // Fade the complete group once. Fading each child individually
              // lets covered layers show through during a crossfade.
              isolate(buffer => paintList(layer.children, t, w, h, clip, depth + 1, opacity, buffer))
              if (layer.shadow) setShadow(ctx, layer.shadow)
              ctx.drawImage(surfaces[depth + 1].canvas, 0, 0)
            }
            break
          case 'rect':
          case 'ellipse':
            if (layer.shadow) setShadow(ctx, layer.shadow)
            shape(ctx, layer, w, h, t, sample)
            break
          case 'path':
            if (layer.shadow) setShadow(ctx, layer.shadow)
            vector(ctx, layer, geometry!, w, h, t, sample)
            break
          case 'mesh':
            if (alpha === 1) mesh(ctx, layer, solid!, w, h, t, sample)
            else {
              isolate(buffer => mesh(buffer, layer, solid!, w, h, t, sample))
              ctx.drawImage(surfaces[depth + 1].canvas, 0, 0)
            }
            break
          case 'text': {
            const { lines, lineHeight } = layout!
            const x = layer.align === 'center' ? w / 2 : layer.align === 'right' ? w : 0
            ctx.fillStyle = layer.color ?? '#fff'
            for (const [i, line] of lines.entries()) {
              ctx.direction = line.direction
              ctx.fillText(line.text, x, (i + 0.5) * lineHeight)
            }
            break
          }
          case 'image':
          case 'video': {
            const src = layer.type === 'image' ? images.get(layer.src) : videos?.get(layer.id)
            if (src) picture(ctx, src, layer.fit, w, h)
            else if (!inspect) throw new Error(`Missing ${layer.type} frame for "${layer.id}" at frame ${frame}`)
            break
          }
        }
      } finally {
        ctx.restore()
      }
    }

    paintList(project.layers, frame, project.width, project.height, viewport, 0, 1, root)
    return { canvas: root.canvas, bounds, issues: diagnostics }
  }

  return { draw, issues, nativeMotion: !!motion }
}
