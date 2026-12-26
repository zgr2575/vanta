import type { Group, Path } from '../types.js'

export interface FilamentStyle {
  /** CSS color for this strand. Defaults to white. */
  stroke?: string
  /** Pixels before parent transforms. Defaults to 1.5. */
  strokeWidth?: number
  /** From 0 to 1. Defaults to 0.65. */
  opacity?: number
}

export interface FilamentOptions {
  id: string
  width: number
  height: number
  /** Omit for a single untimed drawing. */
  frames?: number
  /** Number of separate curves. Defaults to 24. */
  strands?: number
  /** Points per curve. Defaults to 32. */
  samples?: number
  /** Join the ends with a continuous tangent. Defaults to false. */
  closed?: boolean
  /** Camera distance in the same units as the points. Defaults to 4. */
  lens?: number
  /**
   * u along the strand, v across strands, t = frame / frames.
   * The origin is the center, one unit is half the shorter side.
   * x right, y down, z toward the camera. Omit z for a flat curve.
   */
  point: (u: number, v: number, t: number) => readonly [x: number, y: number, z?: number]
  style?: FilamentStyle | ((v: number, t: number) => FilamentStyle)
}

type XY = [x: number, y: number]
const round = (n: number) => Math.round(n * 100) / 100
const pair = ([x, y]: XY) => round(x) + ' ' + round(y)

// A uniform Catmull-Rom spline through the samples. SVG's S command mirrors
// the previous control point, saving one pair per cubic in the frozen JSON.
function curve(points: XY[], closed: boolean) {
  const n = points.length
  const first = pair(points[0])
  if (points.every(p => pair(p) === first)) return
  const control = (p: XY, before: XY, after: XY) => pair([
    p[0] + (after[0] - before[0]) / 6, p[1] + (after[1] - before[1]) / 6,
  ])
  let d = 'M' + first + 'C' + control(points[0], points[closed ? n - 1 : 0], points[1]) + ' '
  const segments = closed ? n : n - 1
  for (let i = 1; i <= segments; i++) {
    const end = points[i % n]
    const next = closed ? points[(i + 1) % n] : points[i + 1] ?? end
    d += (i === 1 ? '' : 'S') + control(end, next, points[i - 1]) + ' ' + pair(end)
  }
  return closed ? d + 'Z' : d
}

/** Project custom 3D curves into smooth animated light strands, ribbons or contour lines. */
export function filaments(options: FilamentOptions): Group {
  const { id, width, height, frames = 1, strands = 24, samples = 32, closed = false, lens = 4,
    point, style = {} } = options
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Expected a filament id')
  if (typeof point !== 'function') throw new TypeError('Expected a point function')
  if (typeof closed !== 'boolean') throw new TypeError('Expected a boolean for closed')
  for (const [name, value] of Object.entries({ width, height, lens })) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be positive and finite`)
  }
  for (const [name, value] of Object.entries({ frames, strands, samples })) {
    const min = name === 'samples' ? (closed ? 3 : 2) : 1
    if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
  }
  if (frames * strands > 10000 || frames * strands * samples > 512000) {
    throw new RangeError('Use at most 10000 curves and 512000 total samples per filaments call')
  }
  const children: Path[] = []
  const unit = Math.min(width, height) / 2
  for (let f = 0; f < frames; f++) {
    const t = f / frames
    for (let i = 0; i < strands; i++) {
      const v = i / Math.max(1, strands - 1)
      const ink = typeof style === 'function' ? style(v, t) : style
      if (!ink || typeof ink !== 'object' || Array.isArray(ink)) throw new TypeError('Expected a filament style object')
      const { stroke = '#fff', strokeWidth = 1.5, opacity = 0.65 } = ink
      if (typeof stroke !== 'string' || !stroke.trim() || !Number.isFinite(strokeWidth) || strokeWidth < 0 ||
          !Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
        throw new RangeError(`Invalid style at frame ${f}, strand ${i}`)
      }
      if (!strokeWidth || !opacity) continue
      const points: XY[] = []
      for (let j = 0; j < samples; j++) {
        const [x, y, z = 0] = point(j / (closed ? samples : samples - 1), v, t)
        const scale = unit / (1 - z / lens)
        const px = width / 2 + scale * x
        const py = height / 2 + scale * y
        if (![x, y, z].every(Number.isFinite) || z >= lens || !(Math.max(Math.abs(px), Math.abs(py)) <= 1e6)) {
          throw new RangeError(`Invalid projection at frame ${f}, strand ${i}, sample ${j}. Keep z below lens.`)
        }
        points.push([px, py])
      }
      const d = curve(points, closed)
      if (d) children.push({ id: `${id}-${f}-${i}`, type: 'path', d, stroke, strokeWidth, opacity,
        lineCap: 'round', ...(frames > 1 && { start: f, duration: 1 }) })
    }
  }
  return { id, type: 'group', width, height, ...(options.frames !== undefined && { duration: frames }), children }
}
