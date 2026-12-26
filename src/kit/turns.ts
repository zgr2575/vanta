// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import type { Ease, Fill, Group, Layer, Scalar, Shape } from '../types.js'
import { cubicBezier, easings, type Easing, type Point, type Region, type Size } from '../motion-design.js'

export type TurnScene = Layer | Layer[]
/** A rectangle in frame pixels, measured from its top left corner. */
export interface TurnBox extends Region { radius?: number }
export interface TurnOptions {
  /** The frame, normally the project's width and height. */
  size: Size
  /** The old scene. Its clock starts with the turn's group and it is dropped on landing. */
  from: TurnScene
  /** The next scene. Its clock starts at `at`. */
  to: TurnScene
  /** First frame of the move. */
  at: number
  /** Length of the move. On frame `at + frames` only `to` remains, untransformed. */
  frames?: number
  /** Length of the whole group. Defaults to the parent's. */
  duration?: number
  ease?: Ease | Easing
}

type Pair = [number, number]
interface Pose { x: number, y: number, scale: number }
/** A window centered on x, y. Half sizes are given for each clip angle. */
interface View { x: number, y: number, half: Pair[], scene: Pose }
type Support = (degrees: number) => number

const rad = Math.PI / 180
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const list = (scene: TurnScene) => Array.isArray(scene) ? scene : [scene]
const middle = (size: Size): Pose => ({ x: size.width / 2, y: size.height / 2, scale: 1 })
const center = (box: Region): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

const curves: Record<Ease, Easing> = {
  linear: t => t, in: t => t ** 3, out: t => 1 - (1 - t) ** 3,
  inOut: t => t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3, step: t => t < 1 ? 0 : 1,
}
const curve = (ease: Ease | Easing | undefined, fallback: Easing) =>
  typeof ease === 'string' ? curves[ease] : ease ?? fallback

function number(name: string, value: number, min = -Infinity, max = Infinity) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a finite number${min > -Infinity ? ` of at least ${min}` : ''}${max < Infinity ? ` and at most ${max}` : ''}`)
  }
}
function integer(name: string, value: number, min: number) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
}
function region(name: string, box: TurnBox) {
  number(`${name}.x`, box.x)
  number(`${name}.y`, box.y)
  number(`${name}.width`, box.width, 1)
  number(`${name}.height`, box.height, 1)
  number(`${name}.radius`, box.radius ?? 0, 0)
}
function setup(o: TurnOptions, fallback: number, ease: Easing) {
  const n = o.frames ?? fallback
  number('size.width', o.size.width, 1)
  number('size.height', o.size.height, 1)
  integer('at', o.at, 0)
  integer('frames', n, 2)
  if (o.duration !== undefined) integer('duration', o.duration, o.at + n)
  return { n, ease: curve(o.ease, ease) }
}

/** One value per frame from `at`, without the keys a straight line already gives. */
function track(values: number[], at = 0, before = values[0]): Scalar {
  const all = values.map((value, i): Pair => [at + i, Math.round(value * 1e4) / 1e4])
  if (at > 0 && before !== values[0]) all.unshift([at - 1, before])
  const keys: Pair[] = []
  for (const key of all) {
    while (keys.length > 1) {
      const [a, b] = keys.slice(-2)
      if (Math.abs(mix(a[1], key[1], (b[0] - a[0]) / (key[0] - a[0])) - b[1]) > 2e-4) break
      // Check against every value that was dropped too, so error cannot build up.
      if (all.some(([f, v]) => f > a[0] && f < key[0]
        && Math.abs(mix(a[1], key[1], (f - a[0]) / (key[0] - a[0])) - v) > 2e-4)) break
      keys.pop()
    }
    keys.push(key)
  }
  return keys.every(key => key[1] === keys[0][1]) ? keys[0][1] : { keyframes: keys }
}
const times = <T>(n: number, fn: (progress: number, frame: number) => T) =>
  Array.from({ length: n + 1 }, (_, k) => fn(k / n, k))

function stage(id: string, o: TurnOptions, children: Layer[]): Group {
  return { id, type: 'group', ...o.size, clip: true, ...o.duration !== undefined && { duration: o.duration }, children }
}
/** Place a whole scene. A pose names where the frame's center goes. */
function place(id: string, scene: TurnScene, size: Size, poses: Pose[], at = 0): Group {
  return {
    id, type: 'group', ...size, children: list(scene),
    x: track(poses.map(p => p.x - size.width / 2), at),
    y: track(poses.map(p => p.y - size.height / 2), at),
    scale: track(poses.map(p => p.scale), at),
  }
}
/** Scale about a point which stays where it is. */
const zoom = (size: Size, focus: Point, scale: number): Pose => ({
  x: focus.x + (size.width / 2 - focus.x) * scale, y: focus.y + (size.height / 2 - focus.y) * scale, scale,
})
/** Shift a scene, enlarging it only when a diagonal shift would bare an edge. */
function shift(size: Size, dx: number, dy: number): Pose {
  const both = Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6
  return { x: size.width / 2 + dx, y: size.height / 2 + dy,
    scale: both ? 1 + 2 * Math.max(Math.abs(dx) / size.width, Math.abs(dy) / size.height) : 1 }
}

/**
 * Clip one scene to a convex window. A null view is the plain frame: every clip
 * becomes the frame and every angle zero, so resting frames match the scene
 * drawn alone. `at` is where the views start; the frame is plain before it.
 */
function aperture(id: string, scene: TurnScene, size: Size, angles: number[], views: (View | null)[], at = 0): Group {
  const { width: W, height: H } = size
  const half = (i: number, axis: 0 | 1) => views.map(v => v ? Math.max(0, 2 * v.half[i][axis]) : axis ? H : W)
  const turn = (degrees: number) => track(views.map(v => v ? degrees : 0), at, 0)
  const last = angles.length - 1
  const w = half(last, 0), h = half(last, 1)
  const flat = angles.length === 1 && angles[0] === 0
  const sceneX = views.map(v => v ? v.scene.x - v.x : 0)
  const sceneY = views.map(v => v ? v.scene.y - v.y : 0)
  const backX = w.map(value => (value - W) / 2), backY = h.map(value => (value - H) / 2)
  let child: Group = {
    id: id + '-scene', type: 'group', ...size, children: list(scene),
    x: track(flat ? sceneX.map((v, i) => v + backX[i]) : sceneX, at, 0),
    y: track(flat ? sceneY.map((v, i) => v + backY[i]) : sceneY, at, 0),
    scale: track(views.map(v => v?.scene.scale ?? 1), at, 1),
  }
  if (!flat) {
    child = { id: id + '-level', type: 'group', ...size, x: track(backX, at, 0), y: track(backY, at, 0),
      rotation: turn(-angles[last]), children: [child] }
  }
  for (let i = last; i >= 0; i--) {
    const width = half(i, 0), height = half(i, 1)
    const outerW = i ? half(i - 1, 0) : undefined, outerH = i ? half(i - 1, 1) : undefined
    child = {
      id: `${id}-clip${i}`, type: 'group', clip: true, children: [child],
      width: track(width, at, W), height: track(height, at, H),
      x: track(views.map((v, k) => outerW ? (outerW[k] - width[k]) / 2 : v ? v.x - width[k] / 2 : 0), at, 0),
      y: track(views.map((v, k) => outerH ? (outerH[k] - height[k]) / 2 : v ? v.y - height[k] / 2 : 0), at, 0),
      rotation: turn(angles[i] - (i ? angles[i - 1] : 0)),
    }
  }
  return child
}

export type TurnShape = 'circle' | 'ellipse' | 'rounded' | 'lens' | 'hexagon' | 'diamond'
const fan = (count: number) => Array.from({ length: count }, (_, i) => i * 90 / count)
const round = fan(12)
// A lens seen in the frame is mostly its two flanks, so crowd the tangents there.
const flanks = [0, 3, 8, 15, 24, 35, 48, 62].flatMap(angle => angle ? [angle, -angle] : [angle])
const corner = fan(5)
function anglesFor(shape: TurnShape, radius = 1) {
  if (shape === 'diamond') return [45]
  if (shape === 'hexagon') return [30, 90, 150]
  if (shape === 'rounded') return radius > 0 ? corner : [0]
  return shape === 'lens' ? flanks : round
}
/** Distance from the center to the tangent facing a direction. */
function support(shape: TurnShape, a: number, b: number, r = 0): Support {
  return degrees => {
    const c = Math.abs(Math.cos(degrees * rad)), s = Math.abs(Math.sin(degrees * rad))
    switch (shape) {
      case 'circle':
      case 'ellipse': return Math.hypot(a * c, b * s)
      case 'diamond': return Math.max(a * c, b * s)
      case 'hexagon': {
        // Vertices point left and right.
        return Math.max(a * c, a / 2 * c + a * Math.sqrt(3) / 2 * s)
      }
      case 'lens': {
        if (!a) return b * s
        const radius = (a * a + b * b) / (2 * a), d = radius - a
        return Math.atan2(s, c) <= Math.atan2(b, d) ? radius - d * c : b * s
      }
      default: {
        const k = Math.min(r, a, b)
        return (a - k) * c + (b - k) * s + k
      }
    }
  }
}
const halves = (angles: number[], fn: Support, extra = 0): Pair[] =>
  angles.map(angle => [fn(angle) + extra, fn(angle + 90) + extra])

/** The factor by which a shape centered on a point must grow to hold every frame corner. */
function reach(size: Size, at: Point, angles: number[], fn: Support) {
  let factor = 0
  for (const angle of angles.flatMap(value => [value, value + 90])) {
    for (const x of [-at.x, size.width - at.x]) for (const y of [-at.y, size.height - at.y]) {
      factor = Math.max(factor, Math.abs(x * Math.cos(angle * rad) + y * Math.sin(angle * rad)) / fn(angle))
    }
  }
  return factor * 1.002
}
/** The least scale at which a scene centered on the window still fills the part in frame. */
function fill(size: Size, at: Point, a: number, b: number) {
  const { width: W, height: H } = size
  return Math.max(1e-3,
    2 * Math.max(at.x - Math.max(0, at.x - a), Math.min(W, at.x + a) - at.x) / W,
    2 * Math.max(at.y - Math.max(0, at.y - b), Math.min(H, at.y + b) - at.y) / H)
}
/** A solid copy of a window, a little larger, to draw a lit edge behind it. */
function rimmed(id: string, rim: { color: string, width?: number } | undefined, size: Size, angles: number[],
  views: (View | null)[]): Group[] {
  if (!rim) return []
  const width = rim.width ?? Math.min(size.width, size.height) / 240
  number('rim.width', width, 0)
  const plate: Shape = { id: id + '-rim-fill', type: 'rect', fill: rim.color, x: -size.width, y: -size.height,
    width: size.width * 3, height: size.height * 3 }
  const wider = views.map(v => v && { ...v, scene: { ...middle(size), scale: 1 },
    half: v.half.map(([w, h]): Pair => [w > 0 ? w + width : 0, h > 0 ? h + width : 0]) })
  return [{ ...aperture(id + '-rim', plate, size, angles, wider), duration: views.length - 1 }]
}
const during = (group: Group, at: number, duration?: number): Group => ({ ...group, start: at, ...duration !== undefined && { duration } })
const until = (group: Group, duration: number): Group => ({ ...group, duration })

export interface PortalTurnOptions extends TurnOptions {
  /** Where the window opens. Defaults to the center. */
  focus?: Point
  shape?: Exclude<TurnShape, 'rounded'>
  /** Half width of the window on the first frame. Zero opens from nothing. */
  radius?: number
  /** Height over width for an ellipse (default 1.25) or lens (default 2.4, at least 1). */
  aspect?: number
  /** Opening scale of the scene inside. */
  inner?: number
  rim?: { color: string, width?: number }
}
/** A window grows from a point until every frame corner is inside it. */
export function portalTurn(id: string, o: PortalTurnOptions): Group {
  const { size, at, focus = middle(size), shape = 'circle', radius = 0, inner = 0.7 } = o
  const { n, ease } = setup(o, 20, cubicBezier(0.5, 0, 0.5, 1))
  const aspect = shape === 'ellipse' ? o.aspect ?? 1.25 : shape === 'lens' ? o.aspect ?? 2.4 : 1
  number('focus.x', focus.x, 0, size.width)
  number('focus.y', focus.y, 0, size.height)
  number('radius', radius, 0)
  number('inner', inner, 0.05, 4)
  number('aspect', aspect, shape === 'lens' ? 1 : 0.05)
  const angles = anglesFor(shape)
  const unit = support(shape, 1, aspect)
  const end = reach(size, focus, angles, unit)
  const views = times(n, (t, k): View | null => {
    if (k === n) return null
    // Even growth in proportion, but finite from a radius of zero.
    const r = mix(radius, Math.max(radius, end), Math.expm1(2.2 * ease(t)) / Math.expm1(2.2))
    const reachX = unit(0) * r, reachY = unit(90) * r
    const need = Math.max(...[[focus.x, reachX], [size.width - focus.x, reachX], [focus.y, reachY], [size.height - focus.y, reachY]]
      .map(([room, extent]) => room > 0 ? Math.min(1, extent / room) : 0))
    const scale = Math.max(need, mix(inner, 1, easings.enter(t)))
    return { ...focus, half: halves(angles, value => unit(value) * r), scene: zoom(size, focus, scale) }
  })
  return stage(id, o, [
    until(place(id + '-from', o.from, size, [middle(size)]), at + n),
    ...rimmed(id, o.rim, size, angles, views).map(layer => during(layer, at, n)),
    during(aperture(id + '-to', o.to, size, angles, views), at),
  ])
}

export interface WindowTurnOptions extends TurnOptions {
  /** The button, card or panel in the old scene, exactly as drawn there. */
  box: TurnBox
  /** The box's own face in local pixels. It fades over the first fifth. */
  face?: TurnScene
  /** How far the old scene is enlarged with the window. One holds it still. */
  carry?: number
}
/** A pressed control becomes the next scene, which is drawn whole inside it. */
export function windowTurn(id: string, o: WindowTurnOptions): Group {
  const { size, at, box, carry = 1.6 } = o
  const { n, ease } = setup(o, 18, cubicBezier(0.32, 0, 0.12, 1))
  region('box', box)
  number('carry', carry, 1)
  const { width: W, height: H } = size
  const r = Math.min(box.radius ?? 0, box.width / 2, box.height / 2)
  const start = center(box)
  const angles = anglesFor('rounded', r)
  const boxes = times(n, t => {
    const p = ease(t)
    // The shape settles early, while the window is still too small for a crop to matter.
    const shape = ease(clamp(t / 0.45))
    const end: Pair = [W + 2 * r + 4, H + 2 * r + 4]
    const side = mix(Math.sqrt(box.width * box.height), Math.sqrt(end[0] * end[1]), p)
    const ratio = Math.exp(mix(Math.log(box.width / box.height), Math.log(end[0] / end[1]), shape) / 2)
    return { x: mix(start.x, W / 2, p), y: mix(start.y, H / 2, p), p,
      w: Math.max(side * ratio, box.width), h: Math.max(side / ratio, box.height) }
  })
  const views = boxes.map((b, k): View | null => k === n ? null : {
    x: b.x, y: b.y, half: halves(angles, support('rounded', b.w / 2, b.h / 2, r)),
    scene: { x: b.x, y: b.y, scale: fill(size, b, b.w / 2, b.h / 2) },
  })
  const old = boxes.map(b => {
    const scale = Math.max(1, Math.min(mix(1, carry, b.p), b.w / box.width, b.h / box.height))
    // Keep the control under its window without baring the edge of the frame.
    const x = b.x + (W / 2 - start.x) * scale, y = b.y + (H / 2 - start.y) * scale
    const slackX = W / 2 * (scale - 1), slackY = H / 2 * (scale - 1)
    return { x: clamp(x, W / 2 - slackX, W / 2 + slackX), y: clamp(y, H / 2 - slackY, H / 2 + slackY), scale }
  })
  const fade = Math.max(2, Math.round(n / 5))
  const next = during(aperture(id + '-to', o.to, size, angles, views), at)
  const face: Group[] = o.face ? [{
    id: id + '-face', type: 'group', start: at, duration: fade, width: box.width, height: box.height, children: list(o.face),
    x: track(boxes.map(b => b.x - box.width / 2)), y: track(boxes.map(b => b.y - box.height / 2)),
    opacity: track(times(fade, t => 1 - t)),
  }] : []
  return stage(id, o, [until(place(id + '-from', o.from, size, old, at), at + n), next, ...face])
}

export interface DiveTurnOptions extends TurnOptions {
  /** The object to enter. For a hexagon, its width spans opposite vertices. */
  box: TurnBox
  shape?: TurnShape
  /** Size of the next scene relative to the window at the start. Larger is deeper. */
  depth?: number
  /** Frames over which the next scene appears inside the object. */
  reveal?: number
}
/** The camera accelerates into an object. Its inside, seen in parallax, is the next scene. */
export function diveTurn(id: string, o: DiveTurnOptions): Group {
  const { size, at, box, shape = 'rounded', depth = 1.8 } = o
  const { n, ease } = setup(o, 24, cubicBezier(0.4, 0, 0.75, 0.35))
  const reveal = o.reveal ?? Math.max(1, Math.round(n / 5))
  region('box', box)
  number('depth', depth, 1)
  integer('reveal', reveal, 0)
  if (reveal > n) throw new RangeError('reveal must not exceed frames')
  const { width: W, height: H } = size
  const start = center(box)
  const a = box.width / 2
  const b = shape === 'circle' || shape === 'diamond' ? a : shape === 'hexagon' ? a * Math.sqrt(3) / 2 : box.height / 2
  if (shape === 'lens' && b < a) throw new RangeError('A lens must be at least as tall as it is wide')
  const angles = anglesFor(shape, box.radius)
  const unit = support(shape, a, b, box.radius)
  const end = Math.max(1, reach(size, middle(size), angles, unit))
  const plate = Math.max(2 * a / W, 2 * b / H) * depth
  const poses = times(n, t => {
    const p = ease(t)
    const scale = end ** p
    // Hold the framing until the old scene is large enough to cover the pan.
    const slackX = W / 2 * (scale - 1), slackY = H / 2 * (scale - 1)
    const x = clamp(mix(start.x, W / 2, p) + (W / 2 - start.x) * scale, W / 2 - slackX, W / 2 + slackX)
    const y = clamp(mix(start.y, H / 2, p) + (H / 2 - start.y) * scale, H / 2 - slackY, H / 2 + slackY)
    return { x, y, scale, p }
  })
  const views = poses.map((pose, k): View | null => {
    if (k === n) return null
    const { scale } = pose
    const x = pose.x + (start.x - W / 2) * scale, y = pose.y + (start.y - H / 2) * scale
    return { x, y, half: halves(angles, value => unit(value) * scale),
      scene: { x, y, scale: Math.max(plate ** (1 - pose.p), fill(size, { x, y }, a * scale, b * scale)) } }
  })
  const next = during(aperture(id + '-to', o.to, size, angles, views), at)
  if (reveal) next.opacity = track(times(reveal, t => t))
  return stage(id, o, [until(place(id + '-from', o.from, size, poses, at), at + n), next])
}

export interface MatchShape extends TurnBox {
  fill: Fill
  /** Artwork laid out in the box's own pixels. It fades with its side of the move. */
  content?: TurnScene
}
export interface MatchTurnOptions extends TurnOptions {
  /** The shared shape at each end. Leave it out of both scenes; the turn draws it throughout. */
  a: MatchShape
  b: MatchShape
}
interface Clock { move: number, width: number, height: number, sink: number, a: number, b: number }

function traveler(id: string, o: MatchTurnOptions, n: number, clock: (t: number) => Clock): Group {
  const { at, a, b } = o
  const states = times(n, clock)
  const ca = center(a), cb = center(b)
  const width = states.map(s => mix(a.width, b.width, s.width))
  const height = states.map(s => mix(a.height, b.height, s.height))
  const values = (fn: (s: Clock, k: number) => number) => track(states.map(fn), at)
  const radius = values(s => mix(a.radius ?? 0, b.radius ?? 0, s.height))
  const solid = (key: 'a' | 'b'): Shape => ({ id: `${id}-shape-${key}`, type: 'rect', fill: o[key].fill, radius,
    // Two coincident soft edges would darken, so the old fill goes on landing.
    ...key === 'b' ? { opacity: values(s => clamp(s.move)) } : { duration: at + n } })
  const art = (key: 'a' | 'b'): Group[] => {
    const { content, width: w, height: h } = o[key]
    return content ? [{
      id: `${id}-content-${key}`, type: 'group', width: w, height: h, children: list(content),
      x: values((_, k) => (width[k] - w) / 2), y: values((_, k) => (height[k] - h) / 2),
      scale: values((_, k) => Math.min(width[k] / w, height[k] / h)), opacity: values(s => s[key]),
      ...key === 'a' && { duration: at + n },
    }] : []
  }
  return {
    id: id + '-shape', type: 'group', width: track(width, at), height: track(height, at),
    x: values((s, k) => mix(ca.x, cb.x, s.move) - width[k] / 2),
    y: values((s, k) => mix(ca.y, cb.y, s.move) + a.height * 0.1 * s.sink * (1 - s.move) - height[k] / 2),
    children: [solid('a'), solid('b'), ...art('a'), ...art('b')],
  }
}

/** One shape stays on screen and changes role while the old world leaves behind it. */
export function matchTurn(id: string, o: MatchTurnOptions): Group {
  const { size, at, a, b } = o
  const { n, ease } = setup(o, 22, cubicBezier(0.6, 0, 0.18, 1))
  region('a', a)
  region('b', b)
  const from = center(a), to = center(b)
  let dx = from.x - to.x, dy = from.y - to.y
  const length = Math.hypot(dx, dy)
  if (length < 1) [dx, dy] = [0, -1]
  else [dx, dy] = [dx / length, dy / length]
  const away = Math.min(dx ? size.width / Math.abs(dx) : Infinity, dy ? size.height / Math.abs(dy) : Infinity) + 1
  const old = times(n, t => {
    const p = easings.exit(clamp(t / 0.85)) * away
    return { ...middle(size), x: size.width / 2 + dx * p, y: size.height / 2 + dy * p }
  })
  return stage(id, o, [
    during(place(id + '-to', o.to, size, times(n, t => zoom(size, to, mix(1.08, 1, easings.enter(t))))), at),
    until(place(id + '-from', o.from, size, old, at), at + n),
    traveler(id, o, n, t => {
      const p = ease(t)
      return { move: p, width: p, height: p, sink: 0, a: 1 - clamp(t / 0.45), b: clamp((t - 0.55) / 0.45) }
    }),
  ])
}

/** A row loses its content, then its height, then its width, and lands as a pill. */
export function collapseTurn(id: string, o: MatchTurnOptions): Group {
  const { size, at } = o
  const { n, ease } = setup(o, 20, easings.travel)
  region('a', o.a)
  region('b', o.b)
  const from = until(place(id + '-from', o.from, size, [middle(size)]), at + n)
  from.opacity = track(times(n, t => 1 - curves.inOut(clamp((t - 0.1) / 0.6))), at)
  return stage(id, o, [
    during(place(id + '-to', o.to, size, [middle(size)]), at), from,
    traveler(id, o, n, t => {
      const q = clamp((t - 0.25) / 0.75)
      return { move: ease(q), height: curves.out(clamp(q / 0.7)), width: curves.inOut(q),
        sink: curves.inOut(clamp((t - 0.1) / 0.2)), a: 1 - clamp(t / 0.3), b: clamp((t - 0.7) / 0.3) }
    }),
  ])
}

export interface PlaneTurnOptions extends TurnOptions {
  /** Direction of the cuts in degrees. Zero is horizontal, 90 vertical. */
  angle?: number
  /** Frames between consecutive planes. */
  stagger?: number
  /** Opening scale of the scene underneath. */
  settle?: number
  /** The point the scene underneath settles around. */
  focus?: Point
}
export interface SplitTurnOptions extends PlaneTurnOptions {
  /** Open like doors, or slide past each other along the cut. */
  travel?: 'apart' | 'along'
}
export interface ShoveTurnOptions extends PlaneTurnOptions {
  /** Number of equal bands, from 2 to 8. */
  bands?: number
  /** Cut distances from the frame center across the bands, replacing `bands`. */
  cuts?: number[]
  /** Send every other band the opposite way. */
  alternate?: boolean
}

function rename(layers: Layer[], suffix: string): Layer[] {
  return layers.map(layer => layer.type === 'group'
    ? { ...layer, id: layer.id + suffix, children: rename(layer.children, suffix) }
    : { ...layer, id: layer.id + suffix })
}
/** Half the frame's extent along a direction. */
const extent = (size: Size, degrees: number) =>
  (Math.abs(Math.cos(degrees * rad)) * size.width + Math.abs(Math.sin(degrees * rad)) * size.height) / 2

function planes(id: string, o: PlaneTurnOptions, n: number, ease: Easing, angle: number, stagger: number,
  cuts: number[], leave: (index: number) => { along: boolean, sign: number }): Group {
  const { size, at, settle = 1.1, focus = middle(size) } = o
  number('angle', angle)
  number('settle', settle, 1)
  integer('stagger', stagger, 0)
  const length = n - stagger * cuts.length
  if (length < 2) throw new RangeError('stagger leaves no time for each plane to move')
  const across = extent(size, angle + 90) + 2, along = extent(size, angle) + 2
  if (cuts.some((cut, i) => !Number.isFinite(cut) || Math.abs(cut) >= across - 2 || i > 0 && cut <= cuts[i - 1])) {
    throw new RangeError('Cuts must increase and cross the frame')
  }
  const u = { x: Math.cos(angle * rad), y: Math.sin(angle * rad) }
  const v = { x: -u.y, y: u.x }
  const edges = [-across, ...cuts, across]
  const parts = edges.slice(1).map((edge, i): Group => {
    // Neighbors share a pixel of the same picture, which hides the cut at rest.
    const low = edges[i], high = i < cuts.length ? edge + 1 : edge
    const { along: slide, sign } = leave(i)
    const distance = slide ? 2 * along : sign < 0 ? high + across : across - low
    const views = times(n, (_, k): View => {
      const d = sign * distance * ease(clamp((k - i * stagger) / length))
      const move = slide ? { x: u.x * d, y: u.y * d } : { x: v.x * d, y: v.y * d }
      const c = (low + high) / 2, mid = middle(size)
      return { x: mid.x + v.x * c + move.x, y: mid.y + v.y * c + move.y, half: [[along, (high - low) / 2]],
        scene: { x: mid.x + move.x, y: mid.y + move.y, scale: 1 } }
    })
    const plane = until(aperture(`${id}-plane${i}`, i ? rename(list(o.from), `-${id}-${i}`) : o.from,
      size, [angle], views, at), at + n)
    // Until the cut, the first copy is the whole scene and the others are skipped.
    if (i && at) plane.opacity = { keyframes: [[0, 0], [at, 1]], ease: 'step' }
    return plane
  })
  return stage(id, o, [
    during(place(id + '-to', o.to, size, times(n, t => zoom(size, focus, mix(settle, 1, easings.enter(t))))), at),
    ...parts,
  ])
}

/** Cut the old scene in two through a point and move the halves off. */
export function splitTurn(id: string, o: SplitTurnOptions): Group {
  const { size, angle = 72, focus = middle(size), travel = 'apart', stagger = 0 } = o
  const { n, ease } = setup(o, 24, cubicBezier(0.7, 0, 0.2, 1))
  const cut = (focus.y - size.height / 2) * Math.cos(angle * rad) - (focus.x - size.width / 2) * Math.sin(angle * rad)
  return planes(id, o, n, ease, angle, stagger, [cut], i => ({ along: travel === 'along', sign: i ? 1 : -1 }))
}

/** Shove the old scene off in bands, one after another. */
export function shoveTurn(id: string, o: ShoveTurnOptions): Group {
  const { size, angle = 0, stagger = 2, bands = 4, alternate = true } = o
  const { n, ease } = setup(o, 24, easings.exit)
  if (!o.cuts) integer('bands', bands, 2)
  const across = extent(size, angle + 90)
  const cuts = o.cuts ?? Array.from({ length: Math.min(bands, 9) - 1 }, (_, i) => Math.round(across * (2 * (i + 1) / bands - 1)))
  if (cuts.length < 1 || cuts.length > 7) throw new RangeError('Use between 2 and 8 bands')
  return planes(id, o, n, ease, angle, stagger, cuts, i => ({ along: true, sign: alternate && i % 2 ? 1 : -1 }))
}

/** A half plane whose edge has moved `edge` pixels from the frame center. */
function sweep(size: Size, angle: number, edge: number, scene: Pose): View {
  const deep = extent(size, angle) + 2
  const offset = edge - deep, mid = middle(size)
  return { x: mid.x + Math.cos(angle * rad) * offset, y: mid.y + Math.sin(angle * rad) * offset,
    half: [[deep, extent(size, angle + 90) + 2]], scene }
}

export interface MaskTurnOptions extends TurnOptions {
  /** Travel direction in degrees. Zero goes right, 90 down. */
  angle?: number
  /** How far the next scene starts behind its resting place, from 0 to 1 frame. */
  parallax?: number
  /** How far the old scene is pushed along, from 0 to 1 frame. */
  push?: number
  /** Blades that open ahead of the edge and close again, nearest first. */
  colors?: string[]
  /** Greatest width of each blade. */
  blade?: number
}
/** A straight edge slides across, with both worlds moving at different speeds behind it. */
export function maskTurn(id: string, o: MaskTurnOptions): Group {
  const { size, at, angle = 0, parallax = 0.25, push = 0.12, colors = [], blade = size.width * 0.05 } = o
  const { n, ease } = setup(o, 22, easings.travel)
  number('angle', angle)
  number('parallax', parallax, 0, 1)
  number('push', push, 0, 1)
  number('blade', blade, 0)
  const L = extent(size, angle), M = extent(size, angle + 90)
  // Drop rounding noise so an axis-aligned mask needs no compensating zoom.
  const c = Math.round(Math.cos(angle * rad) * 1e9) / 1e9, s = Math.round(Math.sin(angle * rad) * 1e9) / 1e9
  const by = (d: number) => shift(size, c * d, s * d)
  const p = times(n, ease)
  const bars = colors.map((fill, i): Shape => {
    const width = p.map(v => blade * Math.max(0, Math.sin(Math.PI * clamp(v))))
    const at0 = p.map((v, k) => mix(-L, L, v) + width[k] * (i + 0.5))
    return { id: `${id}-blade${i}`, type: 'rect', fill, start: at, duration: n, rotation: angle, height: 2 * M + 4,
      width: track(width.map(w => w ? w + 2 : 0)),
      x: track(at0.map((d, k) => size.width / 2 + c * d - (width[k] ? width[k] + 2 : 0) / 2)),
      y: track(at0.map(d => size.height / 2 + s * d - M - 2)) }
  })
  const views = p.map((v, k) => k === n ? null : sweep(size, angle, mix(-L, L, v), by(-2 * L * parallax * (1 - v))))
  return stage(id, o, [
    until(place(id + '-from', o.from, size, p.map(v => by(2 * L * push * v)), at), at + n),
    ...bars.reverse(), during(aperture(id + '-to', o.to, size, [angle], views), at),
  ])
}

export interface BlockTurnOptions extends TurnOptions {
  /** Colors already in the film. Blocks pick from them at random. */
  colors: string[]
  /** A travel direction in degrees, or the point the blocks burst from. */
  origin?: number | Point
  /** Block width in pixels, at least 8. */
  cell?: number
  tile?: 'square' | 'diamond'
  /** Depth of the ragged edge in blocks. */
  ragged?: number
  seed?: number
}
/** A ragged front of blocks carries the next scene in, covering its edge the whole way. */
export function blockTurn(id: string, o: BlockTurnOptions): Group {
  const { size, at, colors, origin = 35, tile = 'square', ragged = 2.5, seed = 1 } = o
  const { width: W, height: H } = size
  const { n, ease } = setup(o, 28, cubicBezier(0.45, 0, 0.45, 1))
  const cell = Math.round(o.cell ?? W / 24)
  number('cell', cell, 8)
  number('ragged', ragged, 0)
  number('seed', seed)
  if (!colors.length) throw new RangeError('colors must not be empty')
  if (W * H / cell ** 2 > 4096) throw new RangeError('cell is too small for this frame')
  const point = typeof origin === 'object' ? origin : undefined
  const angle = typeof origin === 'number' ? origin : 0
  number('origin', point ? point.x + point.y : angle)
  const L = extent(size, angle), mid = middle(size)
  const far = point ? Math.hypot(Math.max(Math.abs(point.x), Math.abs(W - point.x)), Math.max(Math.abs(point.y), Math.abs(H - point.y))) : 2 * L
  const distance = (x: number, y: number) => point ? Math.hypot(x - point.x, y - point.y)
    : (x - mid.x) * Math.cos(angle * rad) + (y - mid.y) * Math.sin(angle * rad) + L
  const random = (i: number, j: number, k: number) => {
    const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + seed * 53.3) * 43758.5453
    return v - Math.floor(v)
  }
  const diamond = tile === 'diamond'
  const step = diamond ? { x: cell, y: Math.max(4, Math.round(cell * 0.29)) } : { x: cell, y: cell }
  // Every block the edge touches must be drawn, including the slight bulge of
  // the many-sided circle, so this margin is a guarantee and not a taste.
  const margin = (diamond ? cell / 2 : cell * Math.SQRT1_2) + 2 + (point ? far * 0.006 : 0)
  const deepest = margin + ragged * cell
  const front = times(n, t => mix(-deepest, far + deepest, ease(t)))
  const runs = new Map<string, { start: number, duration: number, color: number, d: string }>()
  for (let j = 0; j <= Math.ceil(H / step.y); j++) {
    for (let i = 0; i <= Math.ceil(W / step.x); i++) {
      const x = diamond ? (i + (j % 2) / 2) * step.x : (i + 0.5) * step.x
      const y = diamond ? j * step.y : (j + 0.5) * step.y
      if (!diamond && (i * step.x >= W || j * step.y >= H)) continue
      const d = distance(x, y)
      const reach = margin + Math.floor(random(i, j, 0) * 4) / 3 * ragged * cell
      const start = front.findIndex(p => p > d - reach)
      const found = front.findIndex(p => p >= d + reach)
      const stop = found < 0 ? n : found
      if (start < 0 || stop <= start) continue
      const color = Math.floor(random(i, j, 1) * colors.length)
      const key = `${start}-${stop}-${color}`
      const run = runs.get(key) ?? { start, duration: stop - start, color, d: '' }
      run.d += diamond
        ? `M${x} ${y - step.y - 0.5}L${x + cell / 2 + 0.5} ${y}L${x} ${y + step.y + 0.5}L${x - cell / 2 - 0.5} ${y}Z`
        : `M${i * cell} ${j * cell}h${cell}v${cell}h${-cell}Z`
      runs.set(key, run)
    }
  }
  const angles = point ? fan(8) : [angle] // The blocks hide the facets.
  const views = front.map((p, k): View | null => k === n ? null : point
    ? { ...point, half: angles.map((): Pair => [Math.max(0, p), Math.max(0, p)]), scene: mid }
    : p <= 0 ? { ...mid, half: [[0, 0]], scene: mid } : sweep(size, angle, Math.min(p, 2 * L) - L, mid))
  return stage(id, o, [
    until(place(id + '-from', o.from, size, [mid]), at + n),
    during(aperture(id + '-to', o.to, size, angles, views), at),
    { id: id + '-blocks', type: 'group', ...size, start: at, duration: n,
      children: [...runs].map(([key, { start, duration, color, d }]): Layer =>
        ({ id: `${id}-block-${key}`, type: 'path', d, fill: colors[color], start, duration })) },
  ])
}

export type TurnDirection = 'left' | 'right' | 'up' | 'down'
const directions: Record<TurnDirection, Pair> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }

export interface WhipTurnOptions extends TurnOptions {
  /** Where the camera looks. The pictures move the other way. */
  direction?: TurnDirection
}
/** One fast camera pan between two scenes standing side by side. */
export function whipTurn(id: string, o: WhipTurnOptions): Group {
  const { size, at, direction = 'right' } = o
  const { n, ease } = setup(o, 16, cubicBezier(0.8, 0, 0.12, 1))
  const [dx, dy] = directions[direction]
  const span = dx ? size.width : size.height
  // Whole pixels keep the shared edge closed.
  const pan = times(n, t => Math.round(span * clamp(ease(t))))
  const at0 = (d: number): Pose => ({ x: size.width / 2 + dx * d, y: size.height / 2 + dy * d, scale: 1 })
  return stage(id, o, [
    until(place(id + '-from', o.from, size, pan.map(v => at0(-v)), at), at + n),
    during(place(id + '-to', o.to, size, pan.map(v => at0(span - v))), at),
  ])
}

export interface VelocityTurnOptions extends TurnOptions {
  /** The shared backdrop. Leave it out of both scenes. */
  ground: Fill
  /** Where the content moves. */
  direction?: TurnDirection
  /** Frames before the cut. The rest are the landing. */
  build?: number
  /** Distance before the cut and distance left after it, as a share of the frame. */
  travel?: number
  enter?: number
}
/** Each step doubles until the cut; the next content arrives at that speed and brakes. */
export function velocityTurn(id: string, o: VelocityTurnOptions): Group {
  const { size, at, ground, direction = 'left', travel = 0.1, enter = 0.08 } = o
  const { n } = setup(o, 12, easings.exit)
  if (o.ease) throw new RangeError('velocityTurn sets its own speed')
  const build = o.build ?? Math.max(1, Math.round(n * 0.42))
  integer('build', build, 1)
  if (build >= n) throw new RangeError('build must be shorter than frames')
  number('travel', travel, 0, 1)
  number('enter', enter, 0, 1)
  const [dx, dy] = directions[direction]
  const span = dx ? size.width : size.height
  const land = n - build, tail = 0.3 ** land
  const at0 = (d: number): Pose => ({ x: size.width / 2 + dx * d, y: size.height / 2 + dy * d, scale: 1 })
  // The still frame before the move is frame -1 of the doubling.
  const out = Array.from({ length: build }, (_, k) => at0(span * travel * (2 ** (k + 1) - 1) / (2 ** build - 1)))
  const from = place(id + '-from', o.from, size, at ? [at0(0), ...out] : out, at ? at - 1 : 0)
  return stage(id, o, [
    { id: id + '-ground', type: 'rect', fill: ground },
    until(from, at + build),
    during(place(id + '-to', o.to, size, times(land, (_, k) => at0(-span * enter * (0.3 ** k - tail) / (1 - tail)))), at + build),
  ])
}

export interface FrameTurnOptions extends TurnOptions {
  /** The panel the old frame becomes before it closes. Defaults to a centered square. */
  box?: TurnBox
  /** How much of the shrinking the picture shares, from 0 to 1. */
  follow?: number
  rim?: { color: string, width?: number }
}
/** The old frame becomes a panel over the next scene, sides first, then closes to its center. */
export function frameTurn(id: string, o: FrameTurnOptions): Group {
  const { size, at, follow = 0.45 } = o
  const { width: W, height: H } = size
  const side = Math.min(W, H) * 0.43
  const box = o.box ?? { x: (W - side) / 2, y: (H - side) / 2, width: side, height: side, radius: side * 0.08 }
  const { n, ease } = setup(o, 30, cubicBezier(0.3, 0, 0.1, 1))
  region('box', box)
  number('follow', follow, 0, 1)
  const target = center(box)
  const angles = anglesFor('rounded', box.radius)
  const views = times(n, (t, k): View => {
    const wide = ease(clamp(t / 0.5)), tall = ease(clamp((t - 0.08) / 0.57))
    const close = k === n ? 0 : 1 - easings.exit(clamp((t - 0.65) / 0.35))
    const x = mix(W / 2, target.x, tall), y = mix(H / 2, target.y, tall)
    const w = mix(W, box.width, wide) * close, h = mix(H, box.height, tall) * close
    const scale = Math.max(1e-3, Math.max(w / W, h / H) ** follow)
    return { x, y, half: halves(angles, support('rounded', w / 2, h / 2, (box.radius ?? 0) * tall * close)),
      scene: { x, y, scale } }
  })
  const rim = rimmed(id, o.rim, size, angles, views).map(layer => during(layer, at, n))
  return stage(id, o, [
    during(place(id + '-to', o.to, size, times(n, t => zoom(size, target, mix(1.06, 1, easings.enter(t))))), at),
    ...rim,
    until(aperture(id + '-old', o.from, size, angles, views, at), at + n),
  ])
}
