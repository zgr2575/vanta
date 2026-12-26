// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { easings, tweenWith, type Easing, type Keyframes, type Point, type Region, type Size } from '../motion-design.js'
import type { Fill, Group, Layer, Path, Shape } from '../types.js'

const TAU = 2 * Math.PI
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v))
const round = (v: number) => Math.round(v * 1000) / 1000 || 0
const smooth = (t: number) => t * t * (3 - 2 * t)

function positive(values: Record<string, number>) {
  for (const [name, value] of Object.entries(values)) {
    if (!(value > 0 && value < Infinity)) throw new RangeError(`${name} must be positive and finite`)
  }
}

function whole(values: Record<string, number>, min = 0) {
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
  }
}

function unit(values: Record<string, number>) {
  for (const [name, value] of Object.entries(values)) {
    if (!(value >= 0 && value <= 1)) throw new RangeError(`${name} must be in [0, 1]`)
  }
}

/** Gradient stops need the same hue at zero alpha, or they fade through gray. */
function alpha(color: string, amount: number) {
  const match = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color)
  if (!match) throw new RangeError(`Expected a #rgb or #rrggbb color, not "${color}"`)
  const hex = match[1].length === 3 ? match[1].replace(/./g, c => c + c) : match[1]
  return `rgba(${[0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).join()},${round(amount)})`
}

/** Sample every `step` frames and drop the interior of constant runs. */
function bake(frames: number, fn: (frame: number) => number, step = 1): Keyframes {
  const at: number[] = []
  for (let f = 0; f < frames; f += step) at.push(f)
  if (at[at.length - 1] !== frames - 1) at.push(frames - 1)
  const keys = at.map((f): [number, number] => [f, round(fn(f))])
  return { keyframes: keys.filter(([, v], i) => !(i && i < keys.length - 1 && keys[i - 1][1] === v && keys[i + 1][1] === v)) }
}

/** Stable pseudo-random value for an index. No global state, no clock. */
function hash(seed: number, index: number) {
  let n = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35)
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  n = Math.imul(n ^ (n >>> 13), 0x297a2d39)
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32
}

const box = (id: string, { width, height }: Size, children: Layer[], rest: Partial<Group> = {}): Group =>
  ({ id, type: 'group', x: 0, y: 0, width, height, ...rest, children })

// A round-capped dash of almost no length paints a dot. One stroke width then
// sizes every dot in the path, so a lattice needs a few paths, not thousands.
const dot = (x: number, y: number) => `M${round(x)} ${round(y)}h.01`

/** Move a slanted window across a surface while its content stays in place. */
function slit(id: string, size: Size, thickness: number, angle: number, travel: Keyframes,
  content: Layer[]): Group {
  const a = angle * Math.PI / 180
  const long = 2 * Math.hypot(size.width, size.height)
  const { width: w, height: h } = size
  return {
    id, type: 'group', clip: true, width: thickness, height: long, rotation: angle,
    x: map(travel, s => w / 2 + s * Math.cos(a) - thickness / 2),
    y: map(travel, s => h / 2 + s * Math.sin(a) - long / 2),
    children: [box(id + '-hold', size, content, {
      x: map(travel, s => thickness / 2 - s - w / 2), y: long / 2 - h / 2, rotation: -angle,
    })],
  }
}

const map = (track: Keyframes, fn: (value: number) => number): Keyframes =>
  ({ ...track, keyframes: track.keyframes.map(([f, v]) => [f, fn(v)]) })

const reach = ({ width, height }: Size, angle: number) => {
  const a = angle * Math.PI / 180
  return (Math.abs(Math.cos(a)) * width + Math.abs(Math.sin(a)) * height) / 2
}

export interface LightSweepOptions extends Size {
  at?: number
  /** Frames for one crossing. Default 22. */
  frames?: number
  radius?: number
  /** SVG data in surface coordinates. Lights a mark instead of the rounded box. */
  d?: string
  /** Degrees from vertical, within ±60. Default 18. */
  angle?: number
  /** Band width as a share of the surface width. Default 0.5. */
  band?: number
  color?: string
  /** Peak opacity. Default 0.42. */
  strength?: number
  ease?: Easing
}

/** One soft band of light crosses a card or a mark, clipped to its real outline. */
export function lightSweep(id: string, options: LightSweepOptions): Group {
  const { width, height, at = 0, frames = 22, radius = 0, d, angle = 18, band = 0.5, color = '#ffffff',
    strength = 0.42, ease = easings.travel } = options
  positive({ width, height, band })
  whole({ at })
  whole({ frames }, 1)
  unit({ strength })
  if (!(Math.abs(angle) <= 60)) throw new RangeError('angle must be within 60 degrees of vertical')
  // Nested windows sum to a bell. Each adds only that bell's local step, so
  // the faint outer edges stay below one visible level.
  const levels = 28
  const bell = (k: number) => 0.5 + 0.5 * Math.cos(Math.PI * k / levels)
  const size = { width, height }
  const widest = band * width
  const end = reach(size, angle) + widest / 2
  return box(id, size, Array.from({ length: levels }, (_, i) => {
    const w = widest * (i + 1) / levels
    const face = { id: `${id}-light-${i}`, fill: color, opacity: strength * (bell(i) - bell(i + 1)) }
    return slit(`${id}-band-${i}`, size, w, angle, tweenWith(-end, end, frames, ease), [
      d === undefined ? { ...face, type: 'rect', width, height, radius } : { ...face, type: 'path', d },
    ])
  }), { start: at, duration: frames + 1 })
}

export interface HalftoneBurstOptions extends Point {
  at?: number
  frames?: number
  /** Radius at the first frame, normally the edge of the thing pressed. */
  from?: number
  to?: number
  pitch?: number
  color?: string
}

/** A press answers with a ring of halftone dots that swells, travels and thins. */
export function halftoneBurst(id: string, { x, y, at = 0, frames = 28, from = 40, to = 380, pitch = 15,
  color = '#ff6a3d' }: HalftoneBurstOptions): Group {
  positive({ to, pitch })
  whole({ at })
  whole({ frames }, 2)
  if (!(from >= 0 && from < to)) throw new RangeError('from must be at least zero and less than to')
  if (to / pitch > 120) throw new RangeError('pitch is too fine for this radius')
  const rings: string[][] = []
  const n = Math.ceil(to / pitch)
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const r = Math.hypot(i, j) * pitch
    if (r < from * 0.8 || r > to) continue
    ;(rings[Math.round(r / (pitch / 2))] ??= []).push(dot(to + i * pitch, to + j * pitch))
  }
  return box(id, { width: 2 * to, height: 2 * to }, rings.flatMap((dots, ring): Path[] => dots ? [{
    id: `${id}-ring-${ring}`, type: 'path', d: dots.join(''), stroke: color, lineCap: 'round',
    strokeWidth: bake(frames, f => {
      const t = f / (frames - 1)
      const p = 1 - (1 - t) ** 3
      const width = to * (0.42 - 0.26 * p)
      const crest = 1 - Math.abs(ring * pitch / 2 - (from + (to - from) * p)) / (width / 2)
      return crest > 0 ? pitch * 0.92 * crest ** 0.8 * (1 - t ** 3) : 0
    }),
  }] : []), { x: x - to, y: y - to, start: at, duration: frames })
}

export interface HalftoneFieldOptions extends Size {
  /** Frames to bake, normally the scene duration. */
  frames: number
  pitch?: number
  color?: string
  /** Frames per wave. A scene lasting a whole number of periods loops. */
  period?: number
  /** Direction in which the dots shrink to nothing. Default 'up'. */
  fade?: 'up' | 'down' | 'left' | 'right' | 'none'
  /** Leave this area empty for type. */
  quiet?: Region
}

/** A printed dot field with a slow swell rolling through the dot sizes. */
export function halftoneField(id: string, { width, height, frames, pitch = 26, color = '#ff6a3d', period = 150,
  fade = 'up', quiet }: HalftoneFieldOptions): Group {
  positive({ width, height, pitch, period })
  whole({ frames }, 1)
  const cols = Math.ceil(width / pitch)
  const rows = Math.ceil(height / pitch)
  if (cols * rows > 20_000) throw new RangeError('pitch is too fine; keep the field under 20000 dots')
  const phases = 24
  const gains = fade === 'none' ? 1 : 7
  const buckets: string[][] = []
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i + 0.5) * width / cols
    const y = (j + 0.5) * height / rows
    if (quiet && x > quiet.x && x < quiet.x + quiet.width && y > quiet.y && y < quiet.y + quiet.height) continue
    const u = x / width
    const v = y / height
    const gain = { up: v, down: 1 - v, left: u, right: 1 - u, none: 1 }[fade]
    const level = fade === 'none' ? 0 : Math.round(smooth(gain) * gains) - 1
    if (level < 0) continue
    const phase = 1.1 * u + 0.8 * v + 0.16 * Math.sin(TAU * (u * 1.3 - v * 0.6)) + 0.1 * Math.sin(TAU * v * 1.7)
    const p = Math.floor((phase % 1 + 1) % 1 * phases)
    ;(buckets[level * phases + p] ??= []).push(dot(x, y))
  }
  return box(id, { width, height }, buckets.flatMap((dots, i): Path[] => dots ? [{
    id: `${id}-dots-${i}`, type: 'path', d: dots.join(''), stroke: color, lineCap: 'round',
    strokeWidth: bake(frames, f => {
      const wave = 0.5 + 0.5 * Math.cos(TAU * (i % phases / phases - f / period))
      return pitch * (Math.floor(i / phases) + 1) / gains * (0.2 + 0.7 * wave)
    }, 2),
  }] : []))
}

export interface ReededGlowOptions extends Size {
  frames: number
  /** Hot core at the foot of the glow. */
  color?: string
  rim?: string
  ground?: string
  /** Reed width. Default is 4.5% of the width. */
  pitch?: number
  /** Horizontal center of the light, from 0 to 1. */
  source?: number
  /** Frames for the light to rise. Zero starts it fully risen. */
  rise?: number
  /** Final lean in degrees, reached at the end of `frames`. */
  lean?: number
}

/** Saturated light behind reeded glass. It rises, breathes and slowly leans. */
export function reededGlow(id: string, { width, height, frames, color = '#ff8a3d', rim = '#c2264b', ground = '#0a0a0c',
  pitch = width * 0.045, source = 0.36, rise = 40, lean = 14 }: ReededGlowOptions): Group {
  positive({ width, height, pitch })
  whole({ frames }, 1)
  whole({ rise })
  unit({ source })
  if (!(Math.abs(lean) <= 45)) throw new RangeError('lean must be within 45 degrees')
  // Cover the corners at any lean.
  const span = Math.hypot(width, height)
  const count = Math.ceil(span / pitch)
  if (count > 200) throw new RangeError('pitch is too fine; use at most 200 reeds')
  const foot = (span + height) / 2
  const light: Fill = { type: 'linear', angle: -90, stops: [
    [0, color], [0.3, color], [0.64, rim], [1, alpha(rim, 0)]] }
  const glass: Fill = { type: 'linear', stops: [[0, 'rgba(0,0,0,.5)'], [0.3, 'rgba(0,0,0,0)'],
    [0.5, 'rgba(0,0,0,0)'], [0.75, 'rgba(0,0,0,.14)'], [1, 'rgba(0,0,0,.5)']] }
  const reeds: Shape[] = []
  for (let i = 0; i < count; i++) {
    const left = (width - span) / 2 + i * pitch
    const top = (f: number) => {
      const p = rise ? easings.enter(f / rise) : 1
      const u = ((left + pitch / 2) / width - source) / (0.16 + 0.72 * p)
      const lift = p * (0.86 + 0.05 * Math.sin(f / 38 + i * 0.09))
      return height - height * lift * Math.sqrt(Math.max(0, 1 - u * u))
    }
    const shared = { type: 'rect' as const, x: round(left), y: bake(frames, top, 2), width: pitch + 0.5,
      height: bake(frames, f => foot - top(f), 2) }
    reeds.push({ ...shared, id: `${id}-reed-${i}`, fill: light }, { ...shared, id: `${id}-glass-${i}`, fill: glass })
  }
  return box(id, { width, height }, [
    { id: id + '-ground', type: 'rect', fill: ground, width, height },
    box(id + '-lean', { width, height }, reeds, { rotation: tweenWith(0, lean, frames, 'inOut') }),
    { id: id + '-shade', type: 'rect', width, height,
      fill: { type: 'linear', angle: 90, stops: [[0, ground], [0.08, ground], [0.6, alpha(ground, 0)]] } },
  ], { clip: true })
}

export interface ArcFieldOptions extends Size {
  frames: number
  color?: string
  opacity?: number
  strokeWidth?: number
  gap?: number
  /** Growth in radius, in pixels per frame. */
  speed?: number
  /** Center in pixels. Defaults to below the bottom edge. */
  center?: Point
}

/** Hairline ripples widen from a point outside the frame. */
export function arcField(id: string, { width, height, frames, color = '#ffffff', opacity = 0.24, strokeWidth = 2,
  gap = height * 0.12, speed = 1.6, center = { x: width / 2, y: height * 1.25 } }: ArcFieldOptions): Group {
  positive({ width, height, gap, strokeWidth })
  whole({ frames }, 2)
  unit({ opacity })
  if (!(speed >= 0 && speed < Infinity)) throw new RangeError('speed must be at least zero')
  const far = Math.hypot(Math.max(center.x, width - center.x), Math.max(center.y, height - center.y))
  const near = Math.hypot(Math.max(0, -center.x, center.x - width), Math.max(0, -center.y, center.y - height))
  const grown = speed * (frames - 1)
  const first = Math.floor((near - grown) / gap)
  const last = Math.ceil(far / gap)
  if (last - first > 400) throw new RangeError('gap is too small for this field')
  const rings: Shape[] = []
  for (let i = first; i <= last; i++) {
    const r = (f: number) => Math.max(0, i * gap + speed * f)
    if (!r(frames - 1)) continue
    rings.push({
      id: `${id}-arc-${i - first}`, type: 'ellipse', fill: 'transparent', stroke: color, strokeWidth,
      x: bake(frames, f => center.x - r(f)), y: bake(frames, f => center.y - r(f)),
      width: bake(frames, f => 2 * r(f)), height: bake(frames, f => 2 * r(f)),
      opacity: bake(frames, f => opacity * clamp(r(f) / gap)),
    })
  }
  return box(id, { width, height }, rings, { clip: true })
}

export interface HorizonGridOptions extends Size {
  frames: number
  color?: string
  /** Must match what is behind the grid, because it hides the far lines. */
  ground?: string
  /** Horizon height as a share of the box. Default 0.5. */
  horizon?: number
  /** Distance between vertical lines at the bottom edge. */
  cell?: number
  /** Rows passed per second at `fps`. Zero holds still. */
  speed?: number
  fps?: number
  opacity?: number
}

/** A perspective floor that travels toward the camera. */
export function horizonGrid(id: string, { width, height, frames, color = '#7c8cff', ground = '#07080d', horizon = 0.5,
  cell = width / 8, speed = 1, fps = 30, opacity = 0.9 }: HorizonGridOptions): Group {
  positive({ width, height, cell, fps })
  whole({ frames }, 1)
  unit({ horizon, opacity })
  if (horizon > 0.95) throw new RangeError('horizon must leave room for the floor')
  if (!(speed >= 0 && speed < Infinity)) throw new RangeError('speed must be at least zero')
  const top = height * horizon
  const floor = height - top
  const row = 0.32
  const far = 9
  const passed = speed * (frames - 1) / fps
  const count = Math.ceil((far - 1) / row + passed)
  if (count > 1000) throw new RangeError('speed passes too many rows in this duration')
  let rails = ''
  const reachX = Math.ceil(width * far / 2 / cell)
  // Start the rails at the far row, where they are still distinguishable.
  for (let i = -reachX; i <= reachX; i++) {
    rails += `M${round(width / 2 + i * cell / far)} ${round(top + floor / far)}L${round(width / 2 + i * cell)} ${height}`
  }
  const rows = Array.from({ length: count }, (_, i): Shape => {
    const z = (f: number) => Math.max(0.5, 1 + i * row - passed * row * (frames > 1 ? f / (frames - 1) : 0))
    return {
      id: `${id}-row-${i}`, type: 'rect', fill: color, width, height: bake(frames, f => clamp(2.4 / z(f), 0.6, 2.4)),
      y: bake(frames, f => top + floor / z(f)),
      opacity: bake(frames, f => z(f) < 0.97 ? 0 : opacity * clamp((far - z(f)) / (far * 0.7))),
    }
  })
  return box(id, { width, height }, [
    { id: id + '-rails', type: 'path', d: rails, stroke: color, strokeWidth: 2, opacity },
    ...rows,
    { id: id + '-haze', type: 'rect', y: top, width, height: floor * 0.45,
      fill: { type: 'linear', angle: 90, stops: [[0, ground], [0.26, ground], [1, alpha(ground, 0)]] } },
  ], { clip: true })
}

export interface CalibrationGridOptions extends Size {
  at?: number
  /** Frames for the plate to open from its center. Zero shows it at once. */
  frames?: number
  cell?: number
  /** A stronger line and a cross every this many cells. */
  major?: number
  color?: string
  accent?: string
  /** Opacity of the major lines. Minor lines use half. */
  opacity?: number
}

/** A measured plate: fine grid, registration crosses, edge ticks and corner marks. */
export function calibrationGrid(id: string, { width, height, at = 0, frames = 24, cell = 40, major = 4,
  color = '#8fa0b8', accent = '#ff6a3d', opacity = 0.3 }: CalibrationGridOptions): Group {
  positive({ width, height, cell })
  whole({ at, frames })
  whole({ major }, 1)
  unit({ opacity })
  if ((width + height) / cell > 2000) throw new RangeError('cell is too small for this plate')
  // Measure from the center so opposite edges always match.
  const lines = (length: number) => {
    const n = Math.floor(length / 2 / cell)
    return Array.from({ length: 2 * n + 1 }, (_, i) => ({ at: round(length / 2 + (i - n) * cell), major: !((i - n) % major) }))
  }
  const xs = lines(width)
  const ys = lines(height)
  const rule = (strong: boolean) => xs.filter(x => x.major === strong).map(x => `M${x.at} 0V${height}`).join('')
    + ys.filter(y => y.major === strong).map(y => `M0 ${y.at}H${width}`).join('')
  const crosses = xs.filter(x => x.major).flatMap(x => ys.filter(y => y.major)
    .map(y => `M${x.at - 7} ${y.at}h14M${x.at} ${y.at - 7}v14`)).join('')
  const ticks = xs.map(({ at: x, major: m }) => `M${x} 0v${m ? 16 : 8}M${x} ${height}v${m ? -16 : -8}`).join('')
    + ys.map(({ at: y, major: m }) => `M0 ${y}h${m ? 16 : 8}M${width} ${y}h${m ? -16 : -8}`).join('')
  const arm = Math.min(44, width / 4, height / 4)
  const corners = `M0 ${arm}V0H${arm}M${width - arm} 0H${width}V${arm}M${width} ${height - arm}V${height}H${width - arm}M${arm} ${height}H0V${height - arm}`
  const plate: Path[] = [
    ...major > 1 ? [{ id: id + '-minor', type: 'path' as const, d: rule(false), stroke: color, opacity: opacity / 2 }]
      .filter(p => p.d) : [],
    { id: id + '-major', type: 'path', d: rule(true), stroke: color, opacity },
    { id: id + '-ticks', type: 'path', d: ticks, stroke: color, strokeWidth: 1.5, opacity: Math.min(1, opacity * 2.4) },
    { id: id + '-crosses', type: 'path', d: crosses, stroke: accent, strokeWidth: 1.5 },
  ]
  const marks: Path = { id: id + '-corners', type: 'path', d: corners, stroke: accent, strokeWidth: 3 }
  if (!frames) return box(id, { width, height }, [...plate, marks], { start: at })
  const open = tweenWith(0, 1, frames, easings.travel)
  return box(id, { width, height }, [
    box(id + '-open', { width, height }, [
      box(id + '-plate', { width, height }, plate, { x: map(open, p => width / 2 * (p - 1)) }),
    ], { clip: true, x: map(open, p => width / 2 * (1 - p)), width: map(open, p => width * p) }),
    { ...marks, scale: tweenWith(1.06, 1, frames, easings.enter), opacity: tweenWith(0, 1, Math.ceil(frames / 3), 'out') },
  ], { start: at })
}

export interface TravellingBeamOptions {
  /** Trace a rounded box, or connect points for a route. */
  route: Region & { radius?: number } | Point[]
  frames: number
  /** Frames for one trip. Default is `frames`. */
  period?: number
  /** Tail length as a share of the route. */
  tail?: number
  color?: string
  head?: string
  strokeWidth?: number
  /** Opacity of the resting route line. */
  rail?: number
}

/** A comet of light runs around an edge or along a connection. */
export function travellingBeam(id: string, { route, frames, period = frames, tail = 0.26, color = '#5b8cff',
  head = '#ffffff', strokeWidth = 3, rail = 0.16 }: TravellingBeamOptions): Group {
  positive({ period, tail, strokeWidth })
  whole({ frames }, 1)
  unit({ tail, rail })
  const closed = !Array.isArray(route)
  const corners = closed ? outline(route) : route
  const lengths = [0]
  for (let i = 1; i < corners.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(corners[i].x - corners[i - 1].x, corners[i].y - corners[i - 1].y))
  }
  const total = lengths[lengths.length - 1]
  if (!(total > 0 && total < Infinity)) throw new RangeError('route needs at least two different points')
  const spot = (s: number): Point => {
    let i = 1
    while (i < lengths.length - 1 && lengths[i] < s) i++
    const t = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1)
    const [a, b] = [corners[i - 1], corners[i]]
    return { x: round(a.x + (b.x - a.x) * t), y: round(a.y + (b.y - a.y) * t) }
  }
  const at = (s: number) => {
    const { x, y } = spot(s)
    return `${x} ${y}`
  }
  const count = Math.round(clamp(total / 12, 24, 160))
  // A slight overlap hides the anti-aliased joins.
  const pieces = Array.from({ length: count }, (_, i) => {
    const [from, to] = [i * total / count, (i + 1) * total / count]
    const bends = corners.filter((_, k) => lengths[k] > from && lengths[k] < to).map(p => `L${round(p.x)} ${round(p.y)}`)
    return `M${at(from)}${bends.join('')}L${at(Math.min(total, to + 0.4))}`
  })
  // An open route lets the tail leave before the next trip begins.
  const trip = (f: number) => f / period % 1 * (closed ? 1 : 1 + tail)
  const passed = (i: number, f: number) => {
    const behind = trip(f) - i / count
    return closed ? (behind + 1) % 1 : behind
  }
  const light = (i: number, sharp: number) => bake(frames, f => {
    const behind = passed(i, f)
    const p = 1 - Math.max(0, behind - 0.5 / count) / tail
    return behind < 0 || p <= 0 ? 0 : p ** sharp
  })
  // Draw the leading piece only as far as the tip.
  const drawn = pieces.map((_, i) => bake(frames, f => clamp(passed(i, f) * count)))
  const strand = (name: string, stroke: string, width: number, sharp: number, amount: number) =>
    pieces.map((d, i): Path => ({ id: `${id}-${name}-${i}`, type: 'path', d, stroke, strokeWidth: width,
      lineJoin: 'round', strokeProgress: drawn[i], opacity: map(light(i, sharp), v => round(v * amount)) }))
  const bulb = (name: string, fill: string, size: number, blur: number): Shape => {
    const d = strokeWidth * size
    const place = (f: number) => spot(Math.min(1, trip(f)) * total)
    return { id: `${id}-${name}`, type: 'ellipse', width: d, height: d, fill, shadow: { color: fill, blur: strokeWidth * blur },
      x: bake(frames, f => place(f).x - d / 2), y: bake(frames, f => place(f).y - d / 2),
      opacity: bake(frames, f => trip(f) > 1 ? 0 : 1) }
  }
  const base = corners.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join('') + (closed ? 'Z' : '')
  return { id, type: 'group', children: [
    { id: id + '-rail', type: 'path', d: base, stroke: color, strokeWidth: Math.max(1, strokeWidth / 2), opacity: rail, lineJoin: 'round' },
    ...strand('glow', color, strokeWidth * 2.4, 2.4, 0.2),
    ...strand('core', color, strokeWidth, 1.4, 1),
    ...strand('head', head, strokeWidth * 0.8, 9, 1),
    bulb('bloom', color, 2.4, 14),
    bulb('tip', head, 1.8, 4),
  ] }
}

function outline({ x, y, width, height, radius = 0 }: Region & { radius?: number }): Point[] {
  positive({ width, height })
  const r = clamp(radius, 0, Math.min(width, height) / 2)
  const points: Point[] = []
  const steps = r ? 14 : 0
  for (const [cx, cy, turn] of [[x + width - r, y + r, -90], [x + width - r, y + height - r, 0],
    [x + r, y + height - r, 90], [x + r, y + r, 180]]) {
    for (let i = 0; i <= steps; i++) {
      const a = (turn + (steps ? i / steps * 90 : 0)) * Math.PI / 180
      points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
    }
  }
  return [...points, points[0]]
}

export interface RayBurstOptions extends Point {
  at?: number
  frames?: number
  inner?: number
  outer?: number
  count?: number
  colors?: string[]
  strokeWidth?: number
  /** Center direction and spread in degrees. Zero points right. */
  direction?: number
  spread?: number
  seed?: number
}

/** Fine tapered rays leave a point at uneven speeds, then clear completely. */
export function rayBurst(id: string, { x, y, at = 0, frames = 30, inner = 60, outer = 520, count = 56,
  colors = ['#ffffff', '#5b8cff'], strokeWidth = 3, direction = 0, spread = 360, seed = 1 }: RayBurstOptions): Group {
  positive({ outer, strokeWidth, spread })
  whole({ at })
  whole({ frames }, 6)
  whole({ count }, 1)
  if (count > 400 || !colors.length) throw new RangeError('Use 1 to 400 rays and at least one color')
  if (!(inner >= 0 && inner < outer)) throw new RangeError('inner must be at least zero and less than outer')
  const size = { width: 2 * outer, height: 2 * outer }
  return box(id, size, Array.from({ length: count }, (_, i): Group => {
    const r = (k: number) => hash(seed, i * 5 + k)
    const end = inner + (outer - inner) * (0.45 + 0.55 * r(0))
    const delay = Math.floor(r(1) * frames * 0.25)
    const life = frames - delay
    const color = colors[Math.floor(r(2) * colors.length)]
    const front = (f: number) => inner + (end - inner) * (1 - (1 - clamp((f - delay) / (life * 0.72))) ** 3)
    const back = (f: number) => inner + (end - inner) * smooth(clamp((f - delay - life * 0.12) / (life * 0.86)))
    const thick = strokeWidth * (0.45 + 0.55 * r(3))
    return box(`${id}-ray-${i}`, size, [{
      id: `${id}-light-${i}`, type: 'rect', y: outer - thick / 2, height: thick, radius: thick / 2,
      x: bake(frames, f => outer + Math.min(front(f), back(f))), width: bake(frames, f => Math.max(0, front(f) - back(f))),
      fill: { type: 'linear', stops: [[0, alpha(color, 0)], [0.75, color], [1, color]] },
    }], { rotation: round(direction + ((i + 0.5 + (r(4) - 0.5) * 0.8) / count - 0.5) * spread) })
  }), { x: x - outer, y: y - outer, start: at, duration: frames })
}

export interface HorizonGlowOptions extends Size {
  at?: number
  frames?: number
  /** Top of the curve as a share of the height. */
  horizon?: number
  /** Radius of the curve as a multiple of the width. */
  curve?: number
  color?: string
  surface?: string
  glow?: number
}

/** A dark planet edge catches light. The rim tapers away from its highest point. */
export function horizonGlow(id: string, { width, height, at = 0, frames = 54, horizon = 0.66, curve = 0.95,
  color = '#4f7dff', surface = '#05060a', glow = height * 0.16 }: HorizonGlowOptions): Group {
  positive({ width, height, curve, glow })
  if (curve < 0.5) throw new RangeError('curve must be at least 0.5')
  whole({ at, frames })
  unit({ horizon })
  const r = width * curve
  const disc = (name: string, dy: number, fill: string, rest: Partial<Shape> = {}, radius = r): Shape => ({
    id: `${id}-${name}`, type: 'ellipse', x: width / 2 - radius, y: height * horizon + dy,
    width: 2 * radius, height: 2 * radius, fill, ...rest })
  const u = Math.min(width, height) / 1080
  // A slightly flatter disc covers the light except for a crescent. Solve for
  // the radius that meets the rim near each side, so it tapers to nothing.
  const thick = 9 * u
  const side = width * 0.44
  const drop = Math.max(thick, r - Math.sqrt(r * r - side * side) - thick)
  const flatter = (side * side + drop * drop) / (2 * drop)
  const light = [
    disc('air', 0, color, { shadow: { color, blur: glow }, opacity: 0.75 }),
    disc('near', 0, color, { shadow: { color, blur: glow * 0.28 } }),
    disc('core', 3 * u, '#ffffff', { shadow: { color: '#ffffff', blur: 14 * u } }),
  ]
  const lit = frames ? { opacity: tweenWith(0, 1, frames, 'inOut') } : {}
  return box(id, { width, height }, [
    box(id + '-light', { width, height }, light, lit),
    disc('surface', thick, surface, {}, flatter),
  ], { start: at, clip: true })
}

export interface LiftedSurfaceOptions extends Region {
  radius?: number
  fill?: Fill
  /** Darkest shadow hue. Pick a deep shade of the ground, not neutral black. */
  shadow?: string
  /** Height above the ground, from 1 for a chip to 8 for a hero object. */
  level?: number
  /** Bright line along the top edge. */
  edge?: string
  at?: number
  /** Frames to rise. Zero starts lifted. */
  frames?: number
}

/** A card with contact, near and ambient shadows that separate as it rises. */
export function liftedSurface(id: string, options: LiftedSurfaceOptions, ...children: Layer[]): Group {
  const { x, y, width, height, radius = 24, fill = '#ffffff', shadow = '#1a2238', level = 4, edge = '#ffffff',
    at = 0, frames = 0 } = options
  positive({ width, height, level })
  whole({ at, frames })
  if (level > 8) throw new RangeError('level must be at most 8')
  const base = 0.5 + level / 2
  const face = { type: 'rect' as const, width, height, radius }
  const rise = (from: number, to: number) => frames ? tweenWith(from, to, frames, easings.enter, at) : to
  // Each caster is hidden by the face above it. Only its shadow shows.
  const casters = [1, 5, 16].map((k, i): Shape => ({
    ...face, id: `${id}-shadow-${i}`, fill, shadow: { color: alpha(shadow, [0.2, 0.16, 0.22][i]), y: base * k, blur: base * k * 2.4 },
    ...i ? { opacity: rise(0, 1) } : {},
  }))
  return box(id, { width, height }, [
    ...casters,
    { ...face, id: id + '-face', fill },
    ...children,
    { ...face, id: id + '-edge', x: 0.5, y: 0.5, width: width - 1, height: height - 1, fill: 'transparent',
      stroke: alpha(edge, 0.22), strokeWidth: 1 },
  ], { x, y: rise(y + level * 4, y) })
}

export interface PlaneStackOptions extends Region {
  /** Plate fills from bottom to top. */
  planes: Fill[]
  /** Screen distance between plates after they separate. */
  gap?: number
  thickness?: number
  at?: number
  /** Frames for each plate. Zero shows the separated stack. */
  frames?: number
  stagger?: number
  /** Degrees of downward view, from 10 to 80. */
  tilt?: number
  turn?: number
  stroke?: string
}

/** Real lit slabs separate from one block into an exploded stack. */
export function planeStack(id: string, { x, y, width, height, planes, gap = 90, thickness = 18, at = 0, frames = 34,
  stagger = 4, tilt = 32, turn = 45, stroke = 'rgba(255,255,255,.45)' }: PlaneStackOptions): Group {
  positive({ width, height, thickness })
  whole({ at, frames, stagger })
  if (!planes.length || planes.length > 24) throw new RangeError('Use 1 to 24 planes')
  if (!(gap >= 0 && gap < Infinity)) throw new RangeError('gap must be at least zero')
  if (!(tilt >= 10 && tilt <= 80)) throw new RangeError('tilt must be from 10 to 80 degrees')
  const a = turn * Math.PI / 180
  // Fit the turned plate's diagonal to the requested width.
  const side = width / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)))
  const packed = thickness * Math.cos(tilt * Math.PI / 180)
  const middle = (planes.length - 1) / 2
  return box(id, { width, height }, planes.map((fill, i): Layer => {
    const place = (space: number) => height / 2 - thickness / 2 + (middle - i) * space
    const open = packed + gap
    return {
      id: `${id}-plane-${i}`, type: 'mesh', x: (width - side) / 2, width: side, height: thickness, depth: side,
      y: frames ? tweenWith(place(packed), place(open), frames, easings.travel, at + i * stagger) : place(open),
      rotateX: -tilt, rotateY: turn, perspective: width * 12, fill, stroke, strokeWidth: 1.5,
    }
  }), { x, y })
}

export interface MarkRevealOptions extends Size {
  /** The brand's own SVG path, in the coordinates of this box. */
  d: string
  fill: Fill
  /** Trace and echo color. Defaults to the fill when it is a plain color. */
  stroke?: string
  strokeWidth?: number
  at?: number
  /** Frames for the complete reveal. */
  frames?: number
  /** Outline echoes that leave the mark after it fills. */
  echoes?: number
  /** Peak opacity of the closing light. Zero removes it. */
  light?: number
}

/** A mark draws its outline, fills behind a slanted edge, then sends out echoes. */
export function markReveal(id: string, { width, height, d, fill, stroke = typeof fill === 'string' ? fill : '#ffffff',
  strokeWidth = 3, at = 0, frames = 60, echoes = 3, light = 0.6 }: MarkRevealOptions): Group {
  positive({ width, height, strokeWidth })
  whole({ at, echoes })
  whole({ frames }, 20)
  unit({ light })
  const f = (share: number) => Math.round(frames * share)
  const size = { width, height }
  const angle = 18
  const end = reach(size, angle)
  // The window is wide enough for its trailing edge to stay outside the mark.
  const wide = 2 * end + 4
  const mark: Path = { id: id + '-fill', type: 'path', d, fill }
  return box(id, size, [
    ...Array.from({ length: echoes }, (_, i): Path => {
      const start = f(0.56) + i * f(0.06)
      const life = Math.max(1, frames - start)
      return { id: `${id}-echo-${i}`, type: 'path', d, stroke, strokeWidth: Math.max(1, strokeWidth / 2), start, duration: life,
        scale: tweenWith(1, 1.3 + i * 0.16, life, 'out'), opacity: tweenWith(0.55, 0, life, 'out') }
    }),
    { id: id + '-trace', type: 'path', d, stroke, strokeWidth, lineCap: 'round', lineJoin: 'round', duration: f(0.8),
      strokeProgress: tweenWith(0, 1, f(0.5), easings.travel), opacity: tweenWith(1, 0, f(0.2), 'inOut', f(0.58)) },
    { ...slit(id + '-window', size, wide, angle,
      tweenWith(-wide / 2 - end - 2, 0, f(0.36), easings.travel), [mark]), start: f(0.34) },
    ...light ? [lightSweep(id + '-sweep', { ...size, d, at: f(0.68), frames: Math.max(1, frames - f(0.68)), strength: light })] : [],
  ], { start: at })
}
