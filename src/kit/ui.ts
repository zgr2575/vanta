// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { cubicBezier, easings, focusCamera, follow, toScreen, tweenWith } from '../motion-design.js'
import type { CameraMove, CameraTrack, Easing, Keyframes, Point, Region, Size } from '../motion-design.js'
import { sample } from '../time.js'
import type { Group, Label, Layer, Path, Scalar, Shape } from '../types.js'

export interface UiTheme {
  surface: string
  /** Title bar fill. */
  bar: string
  muted: string
  line: string
  accent: string
  font?: string
  /** Shadow color, including alpha. Tint it toward the backdrop. */
  shadow: string
}

export const uiLight: UiTheme = {
  surface: '#ffffff', bar: '#f7f7f9', muted: '#626975', line: '#dfe2e8', accent: '#4c5fd7', shadow: 'rgba(24,32,56,0.24)',
}
export const uiDark: UiTheme = {
  surface: '#15171c', bar: '#1b1e24', muted: '#a0a7b4', line: '#30343d', accent: '#8fa2ff', shadow: 'rgba(0,0,0,0.55)',
}

export interface LayoutMove<Name extends string> {
  /** Local frame where the controls begin moving. */
  at: number
  frames: number
  /** Only the geometry that changes. Omitted values retain their last pose. */
  to: Partial<Record<Name, Partial<Region>>>
  ease?: Easing
}

export interface UiLayoutTracks<Name extends string> {
  /** Spread a box on a shape or clipped group, with all times on the same local clock. */
  boxes: Record<Name, Record<keyof Region, Scalar>>
  /** Resolve the target for a press, selection or camera stop. */
  at(name: Name, frame: number): Region
  /** Attach a fixed-size label or icon to a moving box. Default is its center. */
  pin(name: Name, options?: { u?: number, v?: number, dx?: number, dy?: number }): { x: Scalar, y: Scalar }
}

const axes = ['x', 'y', 'width', 'height'] as const

/**
 * Animate named UI regions across states without swapping entire screens.
 * A panel can expand while its neighbor slides, and each control keeps its id.
 */
export function uiLayout<const Name extends string>(
  initial: Record<Name, Region>, moves: readonly LayoutMove<NoInfer<Name>>[],
): UiLayoutTracks<Name> {
  const names = Object.keys(initial) as Name[]
  const boxes = Object.fromEntries(names.map(name => {
    const { x, y, width, height } = initial[name]
    return [name, { x, y, width, height }]
  })) as UiLayoutTracks<Name>['boxes']
  function box(name: Name) {
    if (!Object.hasOwn(boxes, name)) throw new RangeError(`Unknown UI region "${name}"`)
    return boxes[name]
  }
  const ends = new Map<string, number>()
  function check(name: Name, axis: keyof Region, value: number) {
    if (!Number.isFinite(value) || ((axis === 'width' || axis === 'height') && value < 0)) {
      throw new RangeError(`Invalid ${name}.${axis}`)
    }
  }
  for (const name of names) for (const axis of axes) check(name, axis, initial[name][axis])
  for (const move of moves) {
    integer(move.at, 'move.at')
    integer(move.frames, 'move.frames', 1)
    for (const name of Object.keys(move.to) as Name[]) {
      const target = box(name)
      const patch = move.to[name]
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError(`Expected a rectangle update for "${name}"`)
      if ((ends.get(name) ?? 0) > move.at) throw new RangeError(`Overlapping moves for "${name}"`)
      ends.set(name, move.at + move.frames)
      for (const axis of Object.keys(patch) as (keyof Region)[]) {
        if (!axes.includes(axis)) throw new RangeError(`Unknown geometry field ${axis}`)
        const to = patch[axis]!
        check(name, axis, to)
        const current = target[axis]
        const keys = typeof current === 'number' ? [] : current.keyframes
        const from = typeof current === 'number' ? current : keys.at(-1)![1]
        if (to === from) continue
        // Bake just the moves. The sampler holds the endpoints during pauses.
        const change = tweenWith(from, to, move.frames, move.ease ?? easings.travel, move.at)
        if (keys.at(-1)?.[0] === move.at) keys.pop()
        for (const key of change.keyframes) {
          check(name, axis, key[1])
          keys.push(key)
        }
        target[axis] = { keyframes: keys }
      }
    }
  }
  // A pin is a linear combination of two scalar tracks. Their joint breakpoints
  // are enough even if the origin and size changed at different times.
  function pinned(origin: Scalar, size: Scalar, fraction: number, offset: number): Scalar {
    if (![fraction, offset].every(Number.isFinite)) throw new RangeError('Invalid pin coordinates')
    if (typeof origin === 'number' && typeof size === 'number') return origin + size * fraction + offset
    const times = new Set<number>()
    for (const value of [origin, size]) {
      if (typeof value !== 'number') for (const [frame] of value.keyframes) times.add(frame)
    }
    return { keyframes: [...times].sort((a, b) => a - b).map(f =>
      [f, sample(origin, f) + sample(size, f) * fraction + offset]) }
  }
  return {
    boxes,
    at(name, frame) {
      const b = box(name)
      return { x: sample(b.x, frame), y: sample(b.y, frame), width: sample(b.width, frame), height: sample(b.height, frame) }
    },
    pin(name, { u = 0.5, v = 0.5, dx = 0, dy = 0 } = {}) {
      const b = box(name)
      return { x: pinned(b.x, b.width, u, dx), y: pinned(b.y, b.height, v, dy) }
    },
  }
}

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const mix = (a: number, b: number, p: number) => a + (b - a) * p
/** Leaves briskly, then takes most of its time landing. It never overshoots. */
const aim = cubicBezier(0.3, 0.05, 0.12, 1)

function integer(value: number, name: string, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}`)
}

function beat(fps: number, seconds: number) {
  if (!(fps > 0 && fps < Infinity)) throw new RangeError('fps must be positive and finite')
  return Math.max(1, Math.round(fps * seconds))
}

/** One key per frame, without the interior of holds. */
function bake(frames: number, fn: (frame: number) => number): Keyframes {
  const keys = Array.from({ length: frames }, (_, f): [number, number] => [f, fn(f)])
  return { keyframes: keys.filter(([, v], i) => !i || i === keys.length - 1 || keys[i - 1][1] !== v || keys[i + 1][1] !== v) }
}

const lastKey = (value: Keyframes) => value.keyframes[value.keyframes.length - 1][0]

function pressAt(frame: number, clicks: readonly number[], fps: number) {
  const down = beat(fps, 0.1)
  const up = beat(fps, 0.24)
  return clicks.reduce((most, click) => Math.max(most, frame <= click
    ? easings.enter(clamp((frame - click + down) / down))
    : 1 - easings.enter(clamp((frame - click) / up))), 0)
}

/**
 * Scale for the thing being clicked. Fully down on the click frame, then back
 * to exactly 1. Put it on a group with an explicit width and height.
 */
export function pressScale(clicks: number[], fps: number, depth = 0.05): Scalar {
  for (const click of clicks) integer(click, 'click')
  if (!(depth >= 0 && depth < 1)) throw new RangeError('depth must be in [0, 1)')
  if (!clicks.length) return 1
  return bake(Math.max(...clicks) + beat(fps, 0.24) + 1, f => 1 - depth * pressAt(f, clicks, fps))
}

export interface PointerMove {
  /** First frame of the move. */
  at: number
  frames: number
  to: Point
  /** Sideways arc as a fraction of distance. Zero is straight, for drags. Negative bows the other way. Default 0.14. */
  bow?: number
  ease?: Easing
}

export interface PointerOptions {
  id: string
  fps: number
  from: Point
  moves: PointerMove[]
  /** Contact frames. The pointer must be at rest from press to contact. */
  clicks?: number[]
  /** Frame the pointer appears. Default 0. */
  appear?: number
  /** Leave by `by` pixels while fading. Default: down and right. */
  retreat?: { at: number, frames?: number, by?: Point }
  /** Treat points as positions inside this camera. The arrow itself keeps its size. */
  camera?: CameraTrack
  /** Arrow height in pixels. Default 44. */
  size?: number
  color?: string
  outline?: string
  /** Click ring color. False removes it. */
  ring?: string | false
}

/** Tip position before the camera and the retreat. */
export function pointerPosition({ from, moves }: Pick<PointerOptions, 'from' | 'moves'>, frame: number): Point {
  let start = from
  for (const move of moves) {
    if (frame <= move.at) return start
    if (frame < move.at + move.frames) {
      const p = (move.ease ?? aim)((frame - move.at) / move.frames)
      const dx = move.to.x - start.x
      const dy = move.to.y - start.y
      const length = Math.hypot(dx, dy) || 1
      const wanted = length * (move.bow ?? 0.14)
      const arc = Math.sin(p * Math.PI) * Math.max(-120, Math.min(120, wanted)) / length
      return { x: start.x + dx * p + dy * arc, y: start.y + dy * p - dx * arc }
    }
    start = move.to
  }
  return start
}

// The tip is the origin. Coordinates are 24ths of the arrow height.
const arrow = [[0, 0], [0, 17.1], [4.05, 13.3], [6.9, 19.6], [9.55, 18.45], [6.75, 12.25], [12.2, 12.25]]

/** An arrow pointer with aimed travel, a lifting shadow, a press at each click and a clean exit. */
export function pointer(options: PointerOptions): Group {
  const { id, fps, moves, clicks = [], appear = 0, retreat, camera, size = 44,
    color = '#111216', outline = '#ffffff', ring = '#8fb0ff' } = options
  if (!(size > 0 && size < Infinity)) throw new RangeError('size must be positive and finite')
  integer(appear, 'appear')
  let end = 0
  for (const move of moves) {
    integer(move.at, 'move.at')
    integer(move.frames, 'move.frames', 1)
    if (move.at < end) throw new RangeError('Pointer moves must not overlap')
    end = move.at + move.frames
  }
  for (const click of clicks) {
    integer(click, 'click')
    if (click < appear) throw new RangeError(`Click ${click} happens before the pointer appears`)
    if (moves.some(m => m.at < click && m.at + m.frames > click - beat(fps, 0.1))) {
      throw new RangeError(`Pointer is still moving at click ${click}. Leave ${beat(fps, 0.1)} still frames before contact`)
    }
    end = Math.max(end, click + beat(fps, 0.24))
  }
  const leave = retreat && {
    at: retreat.at, frames: retreat.frames ?? beat(fps, 0.47), by: retreat.by ?? { x: size * 8, y: size * 6 },
  }
  if (leave) {
    integer(leave.at, 'retreat.at')
    integer(leave.frames, 'retreat.frames', 1)
    if (moves.some(m => m.at + m.frames > leave.at) || clicks.some(c => c >= leave.at)) {
      throw new RangeError('Pointer retreats before its moves and clicks finish')
    }
    end = leave.at + leave.frames
  }
  const fadeIn = beat(fps, 0.2)
  end = Math.max(end, appear + fadeIn)
  if (camera && !leave) end = Math.max(end, ...[camera.x, camera.y, camera.scale].map(lastKey))

  const gone = (f: number) => leave ? easings.exit(clamp((f - leave.at) / leave.frames)) : 0
  function tip(f: number): Point {
    const p = pointerPosition(options, f)
    const at = camera ? toScreen(camera, p, f) : p
    return { x: at.x + gone(f) * (leave?.by.x ?? 0), y: at.y + gone(f) * (leave?.by.y ?? 0) }
  }
  // Hand speed only. A camera move must not make a resting pointer lean.
  function speed(f: number) {
    const a = pointerPosition(options, Math.max(0, f - 1))
    const b = pointerPosition(options, f + 1)
    const zoom = camera ? sample(camera.scale, f, 1) : 1
    const away = leave ? (gone(f + 1) - gone(f - 1)) / 2 : 0
    const rate = fps / 30
    return {
      x: ((b.x - a.x) / 2 * zoom + away * (leave?.by.x ?? 0)) * rate,
      y: ((b.y - a.y) / 2 * zoom + away * (leave?.by.y ?? 0)) * rate,
    }
  }
  const lift = (f: number) => {
    const v = speed(f)
    return Math.min(1, Math.hypot(v.x, v.y) / 25)
  }
  const frames = end + 1
  const unit = size / 20
  const d = arrow.map(([x, y], i) => `${i ? 'L' : 'M'}${size + x * unit} ${size + y * unit}`).join(' ') + ' Z'
  const head = (part: string, extra: Partial<Path>): Path => ({ id: `${id}-${part}`, type: 'path', d, fill: color, ...extra })

  const ringFrames = beat(fps, 0.67)
  const rings = ring === false ? [] : clicks.map((click, i): Shape => {
    const width = tweenWith(size * 0.5, size * 2.4, ringFrames)
    const edge = (axis: 'x' | 'y') => bake(ringFrames, f => tip(click + f)[axis] - sample(width, f) / 2)
    return {
      id: `${id}-ring-${i}`, type: 'ellipse', start: click, duration: ringFrames,
      x: edge('x'), y: edge('y'), width, height: width, fill: 'transparent', stroke: ring,
      strokeWidth: tweenWith(size * 0.12, size * 0.02, ringFrames), opacity: tweenWith(0.65, 0, ringFrames),
    }
  })
  return {
    id, type: 'group', ...(leave && { duration: end }),
    children: [...rings, {
      // A square centered on the tip, so lean and press pivot at the contact point.
      id: `${id}-arrow`, type: 'group', width: size * 2, height: size * 2,
      x: bake(frames, f => tip(f).x - size), y: bake(frames, f => tip(f).y - size),
      rotation: bake(frames, f => Math.max(-1, Math.min(1, speed(f).x / 40)) * 7),
      scale: bake(frames, f => mix(0.7, 1, easings.enter(clamp((f - appear) / fadeIn))) * (1 - 0.16 * pressAt(f, clicks, fps))),
      opacity: bake(frames, f => easings.enter(clamp((f - appear) / fadeIn)) * (1 - gone(f))),
      children: [
        // Shadows cannot animate, so fade between resting and airborne ones.
        head('contact', { opacity: bake(frames, f => 1 - lift(f)), shadow: { color: 'rgba(0,0,0,0.38)', y: size * 0.05, blur: size * 0.12 } }),
        head('air', { opacity: bake(frames, lift), shadow: { color: 'rgba(0,0,0,0.26)', x: size * 0.08, y: size * 0.26, blur: size * 0.34 } }),
        head('edge', { stroke: outline, strokeWidth: unit * 2.4, lineJoin: 'round' }),
        head('face', {}),
      ],
    }],
  }
}

export interface ContactOptions {
  id: string
  fps: number
  /** The click frame. */
  at: number
  region: Region
  color?: string
  radius?: number
  /** Match the depth of a target using pressScale(), so both shrink together. Default 0. */
  depth?: number
}

/** A target's answer to a click: a tint on the contact frame and an edge that releases outward. */
export function contact({ id, fps, at, region, color = uiLight.accent, radius = 12, depth = 0 }: ContactOptions): Group {
  integer(at, 'at')
  const frames = beat(fps, 0.5)
  const grow = Math.min(14, region.height * 0.22)
  const out = tweenWith(0, grow, frames)
  const shifted = (base: number, amount: number) => bake(frames + 1, f => base + sample(out, f) * amount)
  return {
    id, type: 'group', start: at, duration: frames, ...region, scale: pressScale([0], fps, depth),
    children: [
      { id: `${id}-tint`, type: 'rect', radius, fill: color, opacity: tweenWith(0.2, 0, frames) },
      {
        id: `${id}-edge`, type: 'rect', x: tweenWith(0, -grow, frames), y: tweenWith(0, -grow, frames),
        width: shifted(region.width, 2), height: shifted(region.height, 2), radius: shifted(radius, 1),
        fill: 'transparent', stroke: color, strokeWidth: tweenWith(3, 1, frames), opacity: tweenWith(0.8, 0, frames),
      },
    ],
  }
}

export interface SelectionOptions {
  id: string
  fps: number
  /** Where the selection goes and when. Moves can interrupt each other. */
  stops: { at: number, region: Region }[]
  color?: string
  radius?: number
  /** Drag the frame open from its top-left corner and add corner handles. */
  handles?: boolean
  /** Interior tint, 0 to 1. Default 0.08. */
  tint?: number
  /** Seconds to settle. Default 0.4. */
  settle?: number
}

/** One selection that travels between regions, rather than several that blink. */
export function selection({ id, fps, stops, color = uiLight.accent, radius = 10, handles = false,
  tint = 0.08, settle = 0.4 }: SelectionOptions): Group {
  if (!stops.length) throw new RangeError('selection needs at least one stop')
  stops.forEach(({ at }, i) => {
    integer(at, 'stop.at')
    if (i && at <= stops[i - 1].at) throw new RangeError('Selection stops must be in time order')
  })
  const start = stops[0].at
  const first = stops[0].region
  const frames = stops[stops.length - 1].at - start + beat(fps, settle * 3)
  const edge = (value: (r: Region) => number, from: number) => follow(
    { keyframes: stops.map(s => [s.at - start, value(s.region)]), ease: 'step' }, { fps, frames, settle, from })
  const grow = handles ? 0 : 8
  const x = edge(r => r.x, first.x - grow)
  const y = edge(r => r.y, first.y - grow)
  const width = edge(r => r.width, handles ? 1 : first.width + grow * 2)
  const height = edge(r => r.height, handles ? 1 : first.height + grow * 2)
  const box = { x, y, width, height, radius: handles ? 0 : radius }
  const side = 12
  const dots = handles ? [[0, 0], [1, 0], [1, 1], [0, 1]].map(([right, bottom], i): Shape => ({
    id: `${id}-handle-${i}`, type: 'rect', width: side, height: side, radius: 2,
    x: bake(frames, f => sample(x, f) + right * sample(width, f) - side / 2),
    y: bake(frames, f => sample(y, f) + bottom * sample(height, f) - side / 2),
    fill: '#ffffff', stroke: color, strokeWidth: 2,
    scale: tweenWith(0, 1, beat(fps, 0.2), easings.enter, beat(fps, 0.25 + i * 0.06)),
  })) : []
  return {
    id, type: 'group', start, children: [
      { id: `${id}-tint`, type: 'rect', ...box, fill: color, opacity: tweenWith(0, tint, beat(fps, 0.2)) },
      { id: `${id}-edge`, type: 'rect', ...box, fill: 'transparent', stroke: color, strokeWidth: 2, opacity: tweenWith(0, 1, beat(fps, 0.13)) },
      ...dots,
    ],
  }
}

export interface ScreenshotOptions<Name extends string = string> {
  id: string
  fps: number
  /** A real capture. */
  src: string
  /** Capture size in interface pixels. A 2x capture of 1440 x 900 is still 1440 x 900 here. */
  stage: Size
  viewport: Region
  /** Named parts of the capture, in stage pixels. */
  regions: Record<Name, Region>
  moves: CameraMove<NoInfer<Name>>[]
  from?: NoInfer<Name> | 'stage'
  /** Darkness outside the focused region. Zero turns it off. Default 0.42. */
  dim?: number
  /** Focus outline. False removes it. */
  accent?: string | false
  radius?: number
  /** Pointer in stage pixels. It stays on its target while the view moves. */
  pointer?: Omit<PointerOptions, 'id' | 'fps' | 'camera'>
  /** Layers attached to the capture, in stage pixels: contact(), selection(), live values. */
  overlays?: Layer[]
}

/** Magnify a capture region by region, dim the rest and keep the pointer on target. */
export function screenshotFocus<const Name extends string>(options: ScreenshotOptions<Name>): Group {
  const { id, fps, src, stage, viewport, regions, moves, from = 'stage', dim = 0.42,
    accent = uiLight.accent, radius = 12, pointer: hand, overlays = [] } = options
  if (!(dim >= 0 && dim <= 1)) throw new RangeError('dim must be in [0, 1]')
  const camera = focusCamera<Name>({ viewport: { width: viewport.width, height: viewport.height }, stage, regions, from, moves })
  const full: Region = { x: 0, y: 0, ...stage }
  const target = (name: string) => name === 'stage' ? full : regions[name as Name]
  const shown = (name: string) => name === 'stage' ? 0 : 1
  const frames = Math.max(0, ...moves.map(m => m.at + m.frames)) + 1

  // Every edge uses the camera's timing, so outline and view land together.
  function along(value: (name: string) => number) {
    const parts = moves.map((m, i) => ({
      m, curve: tweenWith(value(i ? moves[i - 1].to : from), value(m.to), m.frames, m.ease ?? easings.travel, m.at),
    }))
    return (f: number) => {
      const current = parts.findLast(({ m }) => m.at <= f)
      return current ? sample(current.curve, f) : value(from)
    }
  }
  const x = along(n => target(n).x)
  const y = along(n => target(n).y)
  const width = along(n => target(n).width)
  const height = along(n => target(n).height)
  const strength = along(shown)
  const corner = along(n => n === 'stage' ? 0 : Math.min(radius, target(n).width / 2, target(n).height / 2))
  // The inside of a very wide stroke is a rounded hole that can move and resize.
  const wide = 2 * (stage.width + stage.height)
  const box = (outset: number) => ({
    x: bake(frames, f => x(f) - outset), y: bake(frames, f => y(f) - outset),
    width: bake(frames, f => width(f) + outset * 2), height: bake(frames, f => height(f) + outset * 2),
    radius: bake(frames, f => corner(f) + outset), fill: 'transparent',
  })
  const children: Layer[] = [{ id: `${id}-image`, type: 'image', src, fit: 'stretch', ...stage }, ...overlays]
  if (dim > 0) children.push({
    id: `${id}-dim`, type: 'rect', ...box(wide / 2), stroke: '#080b14', strokeWidth: wide, opacity: bake(frames, f => dim * strength(f)),
  })
  if (accent !== false) children.push({
    id: `${id}-focus`, type: 'rect', ...box(0), stroke: accent,
    // Two and a half screen pixels at any zoom.
    strokeWidth: bake(frames, f => 2.5 / sample(camera.scale, f)), opacity: bake(frames, strength),
  })
  return {
    id, type: 'group', ...viewport,
    children: [
      { id: `${id}-view`, type: 'group', clip: true, children: [{ id: `${id}-camera`, type: 'group', ...camera, children }] },
      ...(hand ? [pointer({ ring: accent, ...hand, id: `${id}-pointer`, fps, camera })] : []),
    ],
  }
}

export interface WindowOptions extends Region {
  id: string
  fps: number
  /** Drawn inside the content area. Its origin is the top-left of windowContent(). */
  children: Layer[]
  title?: string
  theme?: UiTheme
  /** Title bar height. Default 44. */
  bar?: number
  radius?: number
  /** Arrival frame. Omit for a window that is already open. */
  enter?: number
}

/** The clear area inside windowFrame(), relative to the window. */
export function windowContent({ width, height, bar = 44, radius = 14 }: Size & { bar?: number, radius?: number }): Region {
  // Keep square content inside the rounded window bezel.
  const inset = Math.ceil(radius * 0.3)
  if (width <= inset * 2 || height <= bar + inset) throw new RangeError('Window is too small for its frame')
  return { x: inset, y: bar, width: width - inset * 2, height: height - bar - inset }
}

/** A neutral desktop window with a hairline, two-part shadow and clipped content. */
export function windowFrame(options: WindowOptions): Group {
  const { id, fps, x, y, width, height, children, title, theme = uiLight, bar = 44, radius = 14, enter } = options
  const content = windowContent(options)
  const box = { width, height, radius }
  const dots = ['#ff5f57', '#febc2e', '#28c840'].map((fill, i): Shape => ({
    id: `${id}-dot-${i}`, type: 'ellipse', x: 18 + i * 20, y: bar / 2 - 6, width: 12, height: 12, fill,
  }))
  const label: Label[] = title ? [{
    id: `${id}-title`, type: 'text', text: title, x: 90, y: bar / 2 - 11, width: width - 180, height: 22,
    fontSize: 15, lineHeight: 22, fontWeight: 500, color: theme.muted, align: 'center', wrap: false,
    ...(theme.font && { fontFamily: theme.font }),
  }] : []
  if (enter !== undefined) integer(enter, 'enter')
  const long = beat(fps, 0.7)
  return {
    id, type: 'group', x, y, width, height,
    ...(enter !== undefined && {
      start: enter, y: tweenWith(y + 40, y, long), scale: tweenWith(0.96, 1, long), opacity: tweenWith(0, 1, beat(fps, 0.3)),
    }),
    children: [
      { id: `${id}-cast`, type: 'rect', ...box, fill: theme.surface, shadow: { color: theme.shadow, y: 28, blur: 64 } },
      { id: `${id}-bar`, type: 'rect', ...box, fill: theme.bar, shadow: { color: theme.shadow, y: 2, blur: 6 } },
      { id: `${id}-surface`, type: 'rect', y: bar, width, height: height - bar, radius, fill: theme.surface },
      // Squares off the top of the surface, where it meets the bar.
      { id: `${id}-join`, type: 'rect', y: bar, width, height: Math.min(radius, height - bar - radius), fill: theme.surface },
      { id: `${id}-content`, type: 'group', ...content, clip: true, children },
      { id: `${id}-rule`, type: 'rect', y: bar - 1, width, height: 1, fill: theme.line },
      ...dots, ...label,
      { id: `${id}-line`, type: 'rect', ...box, fill: 'transparent', stroke: theme.line, strokeWidth: 1 },
    ],
  }
}

export interface ScrollOptions extends Region {
  id: string
  fps: number
  contentHeight: number
  children: Layer[]
  /** `to` is the distance scrolled from the top. */
  moves: { at: number, frames: number, to: number, ease?: Easing }[]
  /** Scrollbar color. False removes it. */
  thumb?: string | false
}

/** Scroll taller content through a clipped view. The bar shows only around movement. */
export function scrollViewport({ id, fps, contentHeight, children, moves, thumb = 'rgba(90,98,115,0.6)', ...view }: ScrollOptions): Group {
  const limit = contentHeight - view.height
  if (!(limit >= 0)) throw new RangeError('contentHeight must be at least the viewport height')
  let end = 0
  for (const { at, frames, to } of moves) {
    integer(at, 'move.at')
    integer(frames, 'move.frames', 1)
    if (at < end) throw new RangeError('Scroll moves must not overlap')
    if (!(to >= 0 && to <= limit)) throw new RangeError(`Scroll position must be in [0, ${limit}]`)
    end = at + frames
  }
  const offset = (f: number) => {
    let position = 0
    for (const { at, frames, to, ease = easings.travel } of moves) {
      if (f <= at) break
      position = f >= at + frames ? to : mix(position, to, ease((f - at) / frames))
    }
    return position
  }
  const fade = beat(fps, 0.2)
  const hold = beat(fps, 0.4)
  const size = Math.min(view.height - 8, Math.max(32, view.height ** 2 / contentHeight))
  const bar: Shape[] = thumb !== false && limit > 0 && moves.length ? [{
    id: `${id}-thumb`, type: 'rect', x: view.width - 10, width: 6, height: size, radius: 3, fill: thumb,
    y: bake(end + 1, f => 4 + (view.height - 8 - size) * offset(f) / limit),
    opacity: bake(end + hold + fade + 1, f => moves.reduce((most, m) => Math.max(most,
      Math.min(clamp((f - m.at + fade) / fade), clamp((m.at + m.frames + hold + fade - f) / fade))), 0)),
  }] : []
  return {
    id, type: 'group', ...view, clip: true, children: [
      { id: `${id}-content`, type: 'group', width: view.width, height: contentHeight, y: bake(end + 1, f => 0 - offset(f)), children },
      ...bar,
    ],
  }
}

export interface BuildOptions {
  id: string
  fps: number
  /** First arrival. Default 0. */
  at?: number
  /** Seconds between arrivals. Default 0.07. */
  stagger?: number
  /** Pixels each layer rises. Default 24. */
  rise?: number
}

/** Bring in complete layers back to front. Children keep their own coordinates and frame 0. */
export function layeredBuild(layers: Layer[], { id, fps, at = 0, stagger = 0.07, rise = 24 }: BuildOptions): Group {
  integer(at, 'at')
  if (!(stagger >= 0 && stagger < Infinity)) throw new RangeError('stagger must be at least zero')
  return {
    id, type: 'group', children: layers.map((layer, i): Group => {
      const delay = at + Math.round(i * stagger * fps)
      return {
        id: `${id}-${i}`, type: 'group', children: [layer],
        y: tweenWith(rise, 0, beat(fps, 0.6), easings.enter, delay),
        opacity: tweenWith(0, 1, beat(fps, 0.3), easings.enter, delay),
      }
    }),
  }
}
