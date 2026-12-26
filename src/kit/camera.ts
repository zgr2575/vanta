// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { follow, tweenWith, type CameraTrack, type Keyframes, type Point, type Region, type Size } from '../motion-design.js'
import { sample } from '../time.js'
import type { Fill, Group, Layer, Path, Scalar, Shadow } from '../types.js'

/** A view: the scene point at the middle of the viewport, and its magnification. */
export interface CameraView extends Point { zoom: number }

export interface CameraStop extends CameraView {
  /** Arrival frame, local to the camera group. */
  at: number
  /** Frames to rest here. At 0, the camera passes through without stopping. Default 0. */
  hold?: number
}

/** Slow idle motion. It starts from zero and repeats exactly every `period` frames. */
export interface CameraDrift {
  /** Peak horizontal offset in screen pixels. Default 6. */
  x?: number
  /** Peak vertical offset in screen pixels. Default 4. */
  y?: number
  /** Extra magnification at mid-period. 0.01 is 1%. Default 0. */
  zoom?: number
  /** Frames per cycle. Default 240. */
  period?: number
}

export interface TravelCameraOptions {
  viewport: Size
  /** Frames to bake, normally the duration of the layer. */
  frames: number
  stops: CameraStop[]
  drift?: CameraDrift
}

function whole(value: number, name: string, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
}
function finite(value: number, name: string) {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`)
}
function positive(value: number, name: string) {
  if (!(value > 0 && value < Infinity)) throw new RangeError(`${name} must be positive and finite`)
}
function box(size: Size, name: string) {
  positive(size.width, name + '.width')
  positive(size.height, name + '.height')
}

function bake(frames: number, fn: (frame: number) => number): Keyframes {
  const values = Array.from({ length: frames }, (_, frame) => fn(frame))
  return { keyframes: values.map((value, frame): [number, number] => [frame, value]).filter(([, value], i) =>
    !(i && i < frames - 1 && values[i - 1] === value && values[i + 1] === value)) }
}

/** Turn per-frame views into the x, y and scale of a viewport-sized group. */
function bakeViews(viewport: Size, frames: number, view: (frame: number) => CameraView, drift?: CameraDrift): CameraTrack {
  box(viewport, 'viewport')
  whole(frames, 'frames', 1)
  const { x: dx = 6, y: dy = 4, zoom: dz = 0, period = 240 } = drift ?? { x: 0, y: 0 }
  finite(dx, 'drift.x')
  finite(dy, 'drift.y')
  finite(dz, 'drift.zoom')
  positive(period, 'drift.period')
  if (dz <= -1) throw new RangeError('drift.zoom must be greater than -1')
  const { width, height } = viewport
  const turn = (frame: number) => 2 * Math.PI * (frame % period) / period
  const zoom = (frame: number) => view(frame).zoom * (1 + dz * (1 - Math.cos(turn(frame))) / 2)
  // Vanta scales a group around its center, so only the off-center part moves it.
  return {
    width, height,
    x: bake(frames, f => (width / 2 - view(f).x) * zoom(f) + dx * Math.sin(turn(f))),
    y: bake(frames, f => (height / 2 - view(f).y) * zoom(f) + dy * Math.sin(2 * turn(f))),
    scale: bake(frames, zoom),
  }
}

/**
 * Monotone cubic through timed knots: smooth speed, no overshoot, rest at the
 * ends. `ratios` holds the log zoom change of each segment. Pan runs early on a
 * push and late on a pull, which keeps the destination from sliding off screen.
 */
function curve(times: number[], values: number[], ratios?: number[]) {
  const spans = times.slice(1).map((time, i) => time - times[i])
  const rises = values.slice(1).map((value, i) => value - values[i])
  const warp = (i: number, s: number) => {
    const r = ratios?.[i] ?? 0
    return Math.abs(r) < 1e-6 ? s : Math.expm1(-r * s) / Math.expm1(-r)
  }
  // Warp speed at the start (s = 0) or end (s = 1) of a segment.
  const rate = (i: number, s: number) => {
    const r = ratios?.[i] ?? 0
    return Math.abs(r) < 1e-6 ? 1 : -r * Math.exp(-r * s) / Math.expm1(-r)
  }
  const speeds = times.map((_, i) => {
    if (!i || i === times.length - 1 || rises[i - 1] * rises[i] <= 0) return 0
    const a = rises[i - 1] / spans[i - 1], b = rises[i] / spans[i]
    const w1 = 2 * spans[i] + spans[i - 1], w2 = spans[i] + 2 * spans[i - 1]
    const mean = (w1 + w2) / (w1 / a + w2 / b)
    // A tangent up to three times the secant keeps each piece monotone.
    return Math.sign(mean) * Math.min(Math.abs(mean), 3 * Math.abs(a) * rate(i - 1, 1), 3 * Math.abs(b) * rate(i, 0))
  })
  return (frame: number) => {
    if (frame <= times[0]) return values[0]
    if (frame >= times[times.length - 1]) return values[values.length - 1]
    let i = 0
    while (frame >= times[i + 1]) i++
    if (!rises[i]) return values[i]
    const u = warp(i, (frame - times[i]) / spans[i])
    const m0 = speeds[i] * spans[i] / rate(i, 0), m1 = speeds[i + 1] * spans[i] / rate(i, 1)
    return values[i] + rises[i] * u * u * (3 - 2 * u) + m0 * u * (1 - u) ** 2 - m1 * u * u * (1 - u)
  }
}

/** The view that fits a rectangle inside `fill` of the viewport. */
export function lookAt(region: Region, viewport: Size, fill = 0.8): CameraView {
  box(region, 'region')
  box(viewport, 'viewport')
  positive(fill, 'fill')
  finite(region.x, 'region.x')
  finite(region.y, 'region.y')
  return {
    x: region.x + region.width / 2,
    y: region.y + region.height / 2,
    zoom: fill * Math.min(viewport.width / region.width, viewport.height / region.height),
  }
}

/**
 * Travel through any number of views in one move. Zoom is interpolated as a
 * ratio, and speed is continuous through stops that have no hold. Use
 * focusCamera when each move should start and end at rest on a named region.
 */
export function travelCamera({ viewport, frames, stops, drift }: TravelCameraOptions): CameraTrack {
  if (!stops.length) throw new RangeError('travelCamera needs at least one stop')
  const times: number[] = [], views: CameraView[] = []
  for (const stop of stops) {
    const { at, hold = 0 } = stop
    whole(at, 'stop.at')
    whole(hold, 'stop.hold')
    finite(stop.x, 'stop.x')
    finite(stop.y, 'stop.y')
    positive(stop.zoom, 'stop.zoom')
    if (times.length && at <= times[times.length - 1]) throw new RangeError(`Camera stop at ${at} starts before the previous one ends`)
    times.push(at)
    views.push(stop)
    if (hold) {
      times.push(at + hold)
      views.push(stop)
    }
  }
  const logs = views.map(view => Math.log(view.zoom))
  const ratios = logs.slice(1).map((value, i) => value - logs[i])
  const x = curve(times, views.map(view => view.x), ratios)
  const y = curve(times, views.map(view => view.y), ratios)
  const zoom = curve(times, logs)
  return bakeViews(viewport, frames, f => ({ x: x(f), y: y(f), zoom: Math.exp(zoom(f)) }), drift)
}

export interface FlightPanel extends Size {
  id: string
  /** Laid out in the panel's own coordinates and clipped to its box. */
  children: Layer[]
  /** Scene position of the top left corner. By default panels run left to right. */
  x?: number
  y?: number
}

export interface FlyThroughOptions {
  id: string
  viewport: Size
  panels: FlightPanel[]
  /** Frames at rest on each panel. Default 36. */
  dwell?: number
  /** Frames between panels. Default 48. */
  travel?: number
  /** Share of the viewport a panel fills. Default 0.8. */
  fill?: number
  /** Zoom halfway between panels, relative to the wider neighbor. Default 0.6. */
  pullBack?: number
  /** Space between automatically placed panels. Default 25% of the viewport width. */
  gap?: number
  /** Automatic panels alternate this far above and below the line. Default 0. */
  stagger?: number
  /** A line that draws ahead of the camera. Set false to leave it out. */
  route?: { color?: string, width?: number } | false
  drift?: CameraDrift
}

export interface Flight {
  layer: Group
  camera: CameraTrack
  /** Frame on which each panel comes to rest. */
  arrivals: number[]
  duration: number
  /** Scene rectangles by panel id. */
  regions: Record<string, Region>
}

function routePath(a: Region, b: Region) {
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2
  const bx = b.x + b.width / 2, by = b.y + b.height / 2
  if (Math.abs(bx - ax) >= Math.abs(by - ay)) {
    const side = bx < ax ? -1 : 1
    const x1 = ax + side * a.width / 2, x2 = bx - side * b.width / 2, mid = (x1 + x2) / 2
    return `M${x1} ${ay} C${mid} ${ay} ${mid} ${by} ${x2} ${by}`
  }
  const side = by < ay ? -1 : 1
  const y1 = ay + side * a.height / 2, y2 = by - side * b.height / 2, mid = (y1 + y2) / 2
  return `M${ax} ${y1} C${ax} ${mid} ${bx} ${mid} ${bx} ${y2}`
}

/** Fly over the steps of a workflow: rest on a panel, pull back, cross the gap and push into the next. */
export function flyThrough(options: FlyThroughOptions): Flight {
  const { id, viewport, panels, dwell = 36, travel = 48, fill = 0.8, pullBack = 0.6,
    gap = viewport.width * 0.25, stagger = 0, route = {}, drift } = options
  if (!panels.length) throw new RangeError('flyThrough needs at least one panel')
  whole(dwell, 'dwell', 1)
  whole(travel, 'travel', 2)
  positive(pullBack, 'pullBack')
  finite(gap, 'gap')
  finite(stagger, 'stagger')
  const regions: Record<string, Region> = Object.create(null)
  const placed: Region[] = []
  let cursor = 0
  for (const [i, panel] of panels.entries()) {
    box(panel, `panel "${panel.id}"`)
    if (panel.id in regions) throw new RangeError(`Duplicate panel id "${panel.id}"`)
    const region = {
      x: panel.x ?? cursor,
      y: panel.y ?? (viewport.height - panel.height) / 2 + (i % 2 ? stagger : -stagger),
      width: panel.width, height: panel.height,
    }
    cursor = region.x + region.width + gap
    placed.push(regions[panel.id] = region)
  }
  const views = placed.map(region => lookAt(region, viewport, fill))
  const stops: CameraStop[] = []
  const lines: Path[] = []
  for (const [i, view] of views.entries()) {
    const at = i * (dwell + travel)
    stops.push({ ...view, at, hold: dwell })
    const next = views[i + 1]
    if (!next) continue
    stops.push({
      at: at + dwell + Math.round(travel / 2),
      x: (view.x + next.x) / 2, y: (view.y + next.y) / 2,
      zoom: Math.min(view.zoom, next.zoom) * pullBack,
    })
    if (route) lines.push({
      id: `${id}-route-${i + 1}`, type: 'path', d: routePath(placed[i], placed[i + 1]),
      stroke: route.color ?? '#7c8cff', strokeWidth: route.width ?? 6, lineCap: 'round',
      strokeProgress: tweenWith(0, 1, Math.max(1, Math.round(travel * 0.6)), 'inOut', at + dwell),
    })
  }
  const duration = panels.length * dwell + (panels.length - 1) * travel
  const camera = travelCamera({ viewport, frames: duration, stops, drift })
  return {
    camera, duration, regions,
    arrivals: panels.map((_, i) => i * (dwell + travel)),
    layer: {
      id, type: 'group', ...camera,
      children: [...lines, ...panels.map((panel, i): Group => ({
        id: `${id}-${panel.id}`, type: 'group', ...placed[i], clip: true, children: panel.children,
      }))],
    },
  }
}

export interface FollowInterrupt extends Point {
  at: number
  /** Frames to look away before the camera returns to the subject. */
  frames: number
  /** Defaults to the following zoom. */
  zoom?: number
}

export interface FollowSubjectOptions {
  viewport: Size
  fps: number
  frames: number
  /** Scene position of the subject's center. */
  subject: { x: Scalar, y: Scalar }
  /** Default 1. */
  zoom?: number
  /** Seconds for the camera to catch a new target. Default 0.7. */
  settle?: number
  /** Seconds to look ahead along the subject's path. Default 0. */
  lead?: number
  /** Look at something else, then return. Camera velocity carries through both changes. */
  interrupts?: FollowInterrupt[]
  drift?: CameraDrift
}

/** Keep a moving subject in view, with interruptions that never stop or snap the camera. */
export function followSubject(options: FollowSubjectOptions): CameraTrack {
  const { viewport, fps, frames, subject, zoom = 1, settle = 0.7, lead = 0, interrupts = [], drift } = options
  whole(frames, 'frames', 1)
  positive(fps, 'fps')
  positive(zoom, 'zoom')
  if (!(lead >= 0 && lead < Infinity)) throw new RangeError('lead must be zero or more seconds')
  let end = 0
  for (const cut of interrupts) {
    whole(cut.at, 'interrupt.at')
    whole(cut.frames, 'interrupt.frames', 1)
    finite(cut.x, 'interrupt.x')
    finite(cut.y, 'interrupt.y')
    positive(cut.zoom ?? zoom, 'interrupt.zoom')
    if (cut.at < end) throw new RangeError(`Interrupt at ${cut.at} starts before the previous one ends`)
    end = cut.at + cut.frames
  }
  // Two springs in a row also ease the acceleration, so a distant new target
  // does not jolt the camera. Four poles settle to 1% at 10.045 / w, not 6.638 / w.
  const spring = { fps, frames, settle: settle * 6.638 / 10.045 }
  const chase = (goal: (frame: number, cut?: FollowInterrupt) => number) => follow(follow({
    keyframes: Array.from({ length: frames }, (_, f) =>
      [f, goal(f, interrupts.find(cut => f >= cut.at && f < cut.at + cut.frames))]),
  }, spring), spring)
  const x = chase((f, cut) => cut ? cut.x : sample(subject.x, f + lead * fps))
  const y = chase((f, cut) => cut ? cut.y : sample(subject.y, f + lead * fps))
  const scale = chase((_, cut) => Math.log(cut?.zoom ?? zoom))
  return bakeViews(viewport, frames, f => ({ x: sample(x, f), y: sample(y, f), zoom: Math.exp(sample(scale, f)) }), drift)
}

export interface Plane {
  id: string
  /**
   * Distance behind the camera's subject, in units of the camera distance at
   * zoom 1. Zero moves exactly with the camera, 1 is twice as far away, and
   * negative values are in front.
   */
  depth: number
  /** Laid out as seen at zoom 1 with the camera centered. */
  children: Layer[]
  opacity?: Scalar
}

/**
 * 2.5D parallax. Flat planes shift and scale by their distance as the camera
 * moves. Works with any CameraTrack, including focusCamera. Planes stay parallel
 * to the screen: there is no tilt, occlusion within a plane or lens blur.
 */
export function multiplane({ id, camera, planes }: { id: string, camera: CameraTrack, planes: Plane[] }): Group {
  const { width, height } = camera
  const frames = 1 + Math.ceil(Math.max(...[camera.x, camera.y, camera.scale].map(track =>
    track.keyframes[track.keyframes.length - 1][0])))
  return {
    id, type: 'group', width, height, clip: true,
    // Paint far to near. The sort is stable, so equal depths keep their order.
    children: planes.toSorted((a, b) => b.depth - a.depth).map((plane): Group => {
      const { depth } = plane
      finite(depth, `plane "${plane.id}" depth`)
      const divide = (f: number) => {
        const d = 1 + depth * sample(camera.scale, f, 1)
        if (d <= 0.01) throw new RangeError(`Camera passes through plane "${plane.id}" at frame ${f}. Increase its depth or lower the zoom`)
        return d
      }
      if (depth <= -1) throw new RangeError(`Plane "${plane.id}" is behind the camera. Depth must be greater than -1`)
      return {
        id: `${id}-${plane.id}`, type: 'group', width, height,
        x: bake(frames, f => sample(camera.x, f) / divide(f)),
        y: bake(frames, f => sample(camera.y, f) / divide(f)),
        scale: bake(frames, f => (1 + depth) * sample(camera.scale, f, 1) / divide(f)),
        ...plane.opacity === undefined ? {} : { opacity: plane.opacity },
        children: plane.children,
      }
    }),
  }
}

export interface FrameScreenshotOptions {
  id: string
  src: string
  /** Pixel size of the image file. */
  source: Size
  /** Part of the image to show, in image pixels. Defaults to all of it. */
  crop?: Region
  /** Scene position and width of the finished frame. Height follows the crop. */
  x?: number
  y?: number
  width: number
  /** Border around the image. Keep it at least 0.3 × radius so corners stay clear. Default 10. */
  bezel?: number
  radius?: number
  /** Height of a plain window bar. Default 0, which leaves it out. */
  bar?: number
  fill?: Fill
  stroke?: string
  shadow?: Shadow
}

export interface ScreenshotFrame {
  layer: Group
  /** The whole frame in scene coordinates. */
  region: Region
  /** Convert a rectangle in image pixels to scene coordinates, for lookAt or focusCamera. */
  locate(region: Region): Region
}

/** Frame a capture without distortion, and find its details in scene coordinates. */
export function frameScreenshot(options: FrameScreenshotOptions): ScreenshotFrame {
  const { id, src, source, crop = { x: 0, y: 0, ...source }, x = 0, y = 0, width, bezel = 10, radius = 18, bar = 0,
    fill = '#20242f', stroke = '#ffffff24', shadow = { color: '#00000073', y: 24, blur: 60 } } = options
  box(source, 'source')
  box(crop, 'crop')
  for (const [name, value] of Object.entries({ x, y, 'crop.x': crop.x, 'crop.y': crop.y })) finite(value, name)
  for (const [name, value] of Object.entries({ bezel, radius, bar })) {
    if (!(value >= 0 && value < Infinity)) throw new RangeError(`${name} must be zero or more`)
  }
  if (crop.x < 0 || crop.y < 0 || crop.x + crop.width > source.width || crop.y + crop.height > source.height) {
    throw new RangeError('crop must stay inside the image')
  }
  positive(width - 2 * bezel, 'width inside the bezel')
  const ratio = (width - 2 * bezel) / crop.width
  const top = bezel + bar
  const height = crop.height * ratio + top + bezel
  const dot = bar * 0.28
  return {
    region: { x, y, width, height },
    locate: r => ({
      x: x + bezel + (r.x - crop.x) * ratio, y: y + top + (r.y - crop.y) * ratio,
      width: r.width * ratio, height: r.height * ratio,
    }),
    layer: {
      id, type: 'group', x, y, width, height,
      children: [
        { id: id + '-frame', type: 'rect', width, height, radius, fill, stroke, strokeWidth: 1, shadow },
        ...bar ? [0, 1, 2].map((i): Layer => ({
          id: `${id}-dot-${i + 1}`, type: 'ellipse', x: bezel + dot + i * dot * 1.7, y: (top - dot) / 2,
          width: dot, height: dot, fill: '#ffffff40',
        })) : [],
        {
          id: id + '-view', type: 'group', x: bezel, y: top,
          width: crop.width * ratio, height: crop.height * ratio, clip: true,
          children: [{
            id: id + '-image', type: 'image', src, fit: 'stretch', x: -crop.x * ratio, y: -crop.y * ratio,
            width: source.width * ratio, height: source.height * ratio,
          }],
        },
      ],
    },
  }
}
