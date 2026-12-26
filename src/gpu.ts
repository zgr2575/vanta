import { createCanvas } from '@napi-rs/canvas'
import { nativeBinding, nativeFallback } from './native.js'
import { sample } from './time.js'
import { holds } from './timeline.js'
import type { Group, Layer, Project, Scalar, Shape } from './types.js'

interface Binding {
  create(width: number, height: number, background: number, capacity: number): {
    adapter: string
    draw(commands: Uint32Array, count: number, pixels: Buffer): void
    close(): void
  }
}

interface Item {
  layer: Group | Shape
  color: number
  children?: Item[]
}

// Establish pixel alignment for the whole track before handing any frames to
// the encoder. Integer endpoints alone don't rule out antialiased edges.
function pixel(value: number) {
  return Number.isInteger(value) && Math.abs(value) <= 16384
}

function aligned(value?: Scalar) {
  if (value === undefined) return true
  if (typeof value === 'number') return pixel(value)
  const { keyframes: keys, ease = 'linear' } = value
  for (let i = 0; i < keys.length; ++i) {
    const [frame, v] = keys[i]
    if (!pixel(v) || !Number.isInteger(frame)) return false
    if (!i || ease === 'step') continue
    const [prev, u] = keys[i - 1]
    if (frame - prev === 1 || u === v) continue
    if (ease !== 'linear' || (v - u) % (frame - prev) !== 0) return false
  }
  return true
}

/** Optional hardware path for pixel-aligned charts and tiled animations.
 * An unsupported scene falls back as a unit, preserving Skia's draw order,
 * resource validation, edge coverage and isolated group opacity. */
export function prepareGpu(project: Project, start = 0, end = project.duration) {
  const mode = process.env.VANTA_GPU
  if (mode !== '1' && mode !== 'auto') return
  function fallback(reason: string) {
    nativeFallback('gpu', reason)
    return undefined
  }
  if (process.platform !== 'win32') return fallback('Direct3D 11 requires Windows')
  const binding = nativeBinding<Binding>('gpu')
  if (!binding) return
  if (project.fonts?.length) return fallback('font resources require Skia')
  const { width, height, duration } = project
  const colors = new Map([['transparent', 0]])
  const swatch = createCanvas(1, 1)
  const ctx = swatch.getContext('2d')

  // Use Skia itself to parse CSS colors. Invalid CSS retains the transparent
  // sentinel, so it too is deferred to the normal resource checks.
  function rgba(css: string) {
    const cached = colors.get(css)
    if (cached !== undefined) return cached
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = 'transparent'
    ctx.fillStyle = css
    ctx.fillRect(0, 0, 1, 1)
    const color = swatch.data().readUInt32LE()
    if ((color >>> 24) !== 255) return
    colors.set(css, color)
    return color
  }

  let capacity = 0
  function plan(layers: Layer[], depth = 0): Item[] | undefined {
    if (depth > 32) return
    const items: Item[] = []
    for (const layer of layers) {
      if ((layer.type !== 'rect' && layer.type !== 'group') || layer.rotation || layer.shadow ||
          !Number.isInteger(layer.start ?? 0) ||
          (layer.opacity ?? 1) !== 1 || (layer.scale ?? 1) !== 1 ||
          !aligned(layer.x) || !aligned(layer.y) || !aligned(layer.width) || !aligned(layer.height)) return
      if (layer.type === 'group') {
        if (layer.clipRadius || layer.clipPath !== undefined) return
        const children = plan(layer.children, depth + 1)
        if (!children) return
        items.push({ layer, color: 0, children })
      } else {
        if (layer.radius || layer.stroke !== undefined || typeof layer.fill !== 'string') return
        const color = rgba(layer.fill)
        if (color === undefined) return
        if (color === 0) continue
        if (++capacity > 65536) return
        items.push({ layer, color })
      }
    }
    return items
  }

  const background = rgba(project.background ?? '#000')
  if (background === undefined) return fallback('expected an opaque or transparent background')
  const items = plan(project.layers)
  if (!items || !capacity) return fallback('expected opaque, pixel-aligned rectangles and simple groups')
  if (mode === 'auto') {
    // Setup and readback can cost more than drawing small stacks on the CPU.
    const draws = holds(project, start, end).reduce((n, run) => n - run.repeat + 1, end - start)
    const overhead = Math.max(512, Math.ceil(width * height / 1024))
    if ((capacity - overhead) * draws < 150_000) return fallback('small workload, using Skia')
  }
  let gpu
  try {
    gpu = binding.create(width, height, background, capacity)
  } catch (error) {
    return fallback(error instanceof Error ? error.message : 'Direct3D 11 setup failed')
  }
  const commands = new Uint32Array(5 * capacity)
  const pixels = Buffer.allocUnsafe(width * height * 4)
  let used = 0

  function paint(list: Item[], frame: number, tx: number, ty: number, w: number, h: number,
    left: number, top: number, right: number, bottom: number) {
    for (const { layer, color, children } of list) {
      const t = frame - (layer.start ?? 0)
      if (t < 0 || t >= (layer.duration ?? Infinity)) continue
      // Linear interpolation can land a few ulps away from an integer.
      const x = tx + Math.round(sample(layer.x, t))
      const y = ty + Math.round(sample(layer.y, t))
      const width = Math.round(sample(layer.width, t, w))
      const height = Math.round(sample(layer.height, t, h))
      if (width <= 0 || height <= 0) continue
      if (layer.type === 'group' && !layer.clip && layer.clipRadius === undefined) {
        paint(children!, t, x, y, width, height, left, top, right, bottom)
        continue
      }
      const x0 = Math.max(x, left), y0 = Math.max(y, top)
      const x1 = Math.min(x + width, right), y1 = Math.min(y + height, bottom)
      if (x0 >= x1 || y0 >= y1) continue
      if (children) {
        paint(children, t, x, y, width, height, x0, y0, x1, y1)
      } else {
        commands[used++] = x0
        commands[used++] = y0
        commands[used++] = x1
        commands[used++] = y1
        commands[used++] = color
      }
    }
  }

  return {
    adapter: gpu.adapter,
    /** Borrowed until the next draw. Binary alpha makes both RGBA layouts identical. */
    draw(frame: number) {
      if (!Number.isInteger(frame) || frame < 0 || frame >= duration) {
        throw new RangeError(`Frame ${frame} is outside [0, ${duration})`)
      }
      used = 0
      paint(items, frame, 0, 0, width, height, 0, 0, width, height)
      gpu.draw(commands, used / 5, pixels)
      return pixels
    },
    close() { gpu.close() },
  }
}
