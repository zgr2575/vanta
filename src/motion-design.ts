import { sample } from './time.js'
import type { Ease, Scalar } from './types.js'

/** Maps progress to progress. Must return 0 at 0 and 1 at 1; it may overshoot between. */
export type Easing = (progress: number) => number
export type Keyframes = Exclude<Scalar, number>
export interface Point { x: number, y: number }
export interface Size { width: number, height: number }
export interface Region extends Point, Size {}

function frameCount(value: number, name: string, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
}

function finite(value: number, name: string) {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`)
}

function positive(value: number, name: string) {
  if (!(value > 0 && value < Infinity)) throw new RangeError(`${name} must be positive and finite`)
}

/** Cubic Bézier easing from (0, 0) to (1, 1). The x handles must stay in [0, 1]. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  for (const value of [x1, y1, x2, y2]) finite(value, 'Bézier handle')
  if (Math.min(x1, x2) < 0 || Math.max(x1, x2) > 1) throw new RangeError('Bézier x handles must be in [0, 1]')
  const at = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  return progress => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    // x(s) never decreases, so bisection is safe even with vertical tangents.
    let low = 0, high = 1
    for (let i = 0; i < 48; i++) {
      const mid = (low + high) / 2
      if (at(x1, x2, mid) < progress) low = mid
      else high = mid
    }
    return at(y1, y2, (low + high) / 2)
  }
}

/** Starting points for interface motion. */
export const easings = {
  /** Arrive quickly, then settle: panels, rows, captions. */
  enter: cubicBezier(0.16, 0.84, 0.28, 1),
  /** Leave rest gently and land softly: cursors and cameras. */
  travel: cubicBezier(0.6, 0.04, 0.2, 1),
  /** Gather speed on the way out. */
  exit: cubicBezier(0.58, 0, 0.88, 0.42),
  /** Pass the target slightly. Reserve it for one small accent per scene. */
  accent: cubicBezier(0.3, 1.4, 0.55, 1),
}

function easing(ease: Ease | Easing): Easing {
  return typeof ease === 'function' ? ease : t => sample({ keyframes: [[0, 0], [1, 1]], ease }, t)
}

/** Drop the interior of constant runs, so held frames stay cheap to export. */
function track(keyframes: [number, number][]): Keyframes {
  return { keyframes: keyframes.filter(([, value], i) =>
    !(i && i < keyframes.length - 1 && keyframes[i - 1][1] === value && keyframes[i + 1][1] === value)) }
}

/** tween() with any easing function. The curve is baked into plain keyframes. */
export function tweenWith(from: number, to: number, frames: number,
  ease: Ease | Easing = easings.enter, delay = 0): Keyframes {
  frameCount(frames, 'frames', 1)
  frameCount(delay, 'delay')
  finite(from, 'from')
  finite(to, 'to')
  const curve = easing(ease)
  return track(Array.from({ length: frames + 1 }, (_, i) =>
    [delay + i, i === 0 ? from : i === frames ? to : from + (to - from) * curve(i / frames)]))
}

export interface FollowOptions {
  fps: number
  /** Frames to bake, normally the duration of the layer. */
  frames: number
  /** Seconds to come within 1% of a new target when starting at rest. Default 0.5. */
  settle?: number
  /** Initial value. Defaults to the target at frame 0. */
  from?: number
}

/**
 * Follow a target with a critically damped spring. Position and velocity both
 * carry through target changes, so a move can be redirected before it lands.
 * Give `ease: 'step'` keyframes for a list of destinations, or a moving track
 * for something that trails it.
 */
export function follow(target: Scalar, { fps, frames, settle = 0.5, from }: FollowOptions): Keyframes {
  positive(fps, 'fps')
  positive(settle, 'settle')
  frameCount(frames, 'frames', 1)
  const stepped = typeof target === 'object' && target.ease === 'step'
  // (1 + z) exp(-z) = 0.01 at this z.
  const w = 6.638352068 / settle
  const dt = 1 / fps
  const decay = Math.exp(-w * dt)
  let goal = sample(target, 0)
  let value = from ?? goal
  let velocity = 0
  finite(value, 'from')
  const goals = Array.from({ length: frames }, (_, f) => sample(target, f))
  for (const g of goals) finite(g, 'target')
  const all = goals.reduce(([a, b], g) => [Math.min(a, g), Math.max(b, g)], [value, value])
  const tolerance = (all[1] - all[0]) * 1e-5
  const keys: [number, number][] = [[0, value]]
  for (let frame = 1; frame < frames; frame++) {
    // Exact solution for a target that is constant or linear across the frame.
    const speed = stepped ? 0 : (goals[frame] - goal) / dt
    const lag = 2 * speed / w
    const offset = value - goal + lag
    const slope = velocity - speed + w * offset
    const rest = (offset + slope * dt) * decay
    value = goal + speed * dt - lag + rest
    velocity = speed + slope * decay - w * rest
    if (!speed && Math.abs(value - goal) <= tolerance && Math.abs(velocity) <= tolerance * w) {
      value = goal
      velocity = 0
    }
    keys.push([frame, value])
    goal = goals[frame]
  }
  return track(keys)
}

export interface CameraMove<Name extends string = string> {
  /** First frame of the move, local to the camera group. */
  at: number
  frames: number
  /** A key of `regions`, or 'stage' for the full view. */
  to: Name | 'stage'
  /** Default easings.travel. */
  ease?: Ease | Easing
  /** Minimum screen pixels around the region. Default 8% of the short side. */
  padding?: number
  /** Default 3. */
  maxZoom?: number
}

export interface CameraOptions<Name extends string = string> {
  viewport: Size
  /** Size of the scene inside the camera. Defaults to the viewport. */
  stage?: Size
  regions: Record<Name, Region>
  /** Opening view. Defaults to the full stage. */
  from?: NoInfer<Name> | 'stage'
  moves: CameraMove<NoInfer<Name>>[]
  /** Never show space beyond the stage. Default true. */
  keepInside?: boolean
}

/** Spread onto a group. Its box is the viewport, which fixes the scale origin. */
export interface CameraTrack extends Size {
  x: Keyframes
  y: Keyframes
  scale: Keyframes
}

/**
 * Focus named rectangles. Zoom changes by equal ratios while pan is tied to the
 * zoom, so every point travels along a straight screen path and stops with the
 * camera. Frames outside the moves hold exactly.
 */
export function focusCamera<const Name extends string>(options: CameraOptions<Name>): CameraTrack {
  const { viewport, stage = viewport, regions, from = 'stage', moves, keepInside = true } = options
  for (const size of [viewport, stage]) {
    positive(size.width, 'width')
    positive(size.height, 'height')
  }
  if (Object.hasOwn(regions, 'stage')) throw new RangeError('"stage" is reserved for the full view')
  const { width, height } = viewport
  const cover = Math.max(width / stage.width, height / stage.height)
  const contain = Math.min(width / stage.width, height / stage.height)

  // A view maps scene point p to p * zoom + (left, top) on screen.
  function view(name: string, padding = Math.min(width, height) * 0.08, maxZoom = 3) {
    positive(maxZoom, 'maxZoom')
    if (!(padding >= 0 && padding * 2 < Math.min(width, height))) throw new RangeError('padding leaves no room for the region')
    let zoom = keepInside ? cover : contain
    let cx = stage.width / 2, cy = stage.height / 2
    if (name !== 'stage') {
      if (!Object.hasOwn(regions, name)) throw new RangeError(`Unknown camera region "${name}"`)
      const region = regions[name as Name]
      finite(region.x, name + '.x')
      finite(region.y, name + '.y')
      positive(region.width, name + '.width')
      positive(region.height, name + '.height')
      zoom = Math.min(maxZoom, (width - 2 * padding) / region.width, (height - 2 * padding) / region.height)
      if (keepInside) zoom = Math.max(zoom, cover)
      cx = region.x + region.width / 2
      cy = region.y + region.height / 2
    }
    let left = width / 2 - cx * zoom
    let top = height / 2 - cy * zoom
    if (keepInside) {
      left = Math.min(0, Math.max(width - stage.width * zoom, left))
      top = Math.min(0, Math.max(height - stage.height * zoom, top))
    }
    if (name !== 'stage') {
      const r = regions[name as Name]
      const slack = 1e-6
      if (r.x * zoom + left < -slack || (r.x + r.width) * zoom + left > width + slack
        || r.y * zoom + top < -slack || (r.y + r.height) * zoom + top > height + slack) {
        throw new RangeError(`Region "${name}" cannot fit without showing space beyond the stage. Set keepInside: false`)
      }
    }
    // Vanta scales a group around its center. Account for that in x and y.
    return { zoom, x: left - width / 2 * (1 - zoom), y: top - height / 2 * (1 - zoom) }
  }

  let current = view(from)
  const x: [number, number][] = [[0, current.x]]
  const y: [number, number][] = [[0, current.y]]
  const scale: [number, number][] = [[0, current.zoom]]
  let end = 0
  for (const move of moves) {
    frameCount(move.at, 'move.at')
    frameCount(move.frames, 'move.frames', 1)
    if (move.at < end) throw new RangeError(`Camera move to "${move.to}" starts before the previous one ends`)
    const next = view(move.to, move.padding, move.maxZoom)
    const ratio = Math.log(next.zoom / current.zoom)
    const curve = easing(move.ease ?? easings.travel)
    for (let i = move.at === end ? 1 : 0; i <= move.frames; i++) {
      const p = i === 0 ? 0 : i === move.frames ? 1 : curve(i / move.frames)
      const mix = ratio ? Math.expm1(ratio * p) / Math.expm1(ratio) : p
      const at = move.at + i
      const between = (a: number, b: number) => p === 1 ? b : a + (b - a) * mix
      x.push([at, between(current.x, next.x)])
      y.push([at, between(current.y, next.y)])
      scale.push([at, between(current.zoom, next.zoom)])
    }
    current = next
    end = move.at + move.frames
  }
  return { width, height, x: track(x), y: track(y), scale: track(scale) }
}

/** Screen position of a scene point. Use it to pin an overlay that must not zoom. */
export function toScreen(camera: CameraTrack, point: Point, frame: number): Point {
  const zoom = sample(camera.scale, frame, 1)
  return {
    x: sample(camera.x, frame) + camera.width / 2 + (point.x - camera.width / 2) * zoom,
    y: sample(camera.y, frame) + camera.height / 2 + (point.y - camera.height / 2) * zoom,
  }
}
