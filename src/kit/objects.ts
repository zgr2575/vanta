// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { easings, type Easing } from '../motion-design.js'
import type { Fill, Group, Layer, Mesh, Scalar, Shadow } from '../types.js'

type Vec = [x: number, y: number, z: number]
/** Three rows. */
type Matrix = [Vec, Vec, Vec]
interface Solid { vertices: Vec[], faces: number[][] }
interface Pose { at: Vec, turn: Matrix }
interface Piece {
  solid: Solid
  fill: Fill
  stroke?: string
  strokeWidth?: number
}
/** A rigid part. The first piece is its body; flat pieces after it are decals. */
interface Part {
  id: string
  pieces: Piece[]
  pose: (frame: number) => Pose
  opacity?: (frame: number) => number
  /** Keep the authored axes. Suits parts that spin about a vertical axis. */
  spins?: boolean
}

export interface ObjectBox {
  /** Prefix for every generated layer id. */
  id: string
  /** The object is centered in this box and may extend past it while it turns. */
  width: number
  height: number
  x?: Scalar
  y?: Scalar
  start?: number
  /** Frames to bake. The last pose holds after that. */
  frames: number
  /** Camera distance as a multiple of the larger side. Default 8; smaller is more dramatic. */
  lens?: number
  shadow?: Shadow
}

/** A flat rectangle printed on a surface, in pixels from its top left corner. */
export interface Mark {
  x: number
  y: number
  width: number
  height: number
  fill: Fill
  radius?: number
}

const identity: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec, b: Vec): Vec =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const apply = (m: Matrix, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
const flip = (m: Matrix): Matrix => [0, 1, 2].map(i => [m[0][i], m[1][i], m[2][i]]) as Matrix
function times(...matrices: Matrix[]) {
  return matrices.reduce((a, b) => {
    const columns = flip(b)
    return a.map(row => columns.map(column => dot(row, column))) as Matrix
  })
}
const radians = (degrees: number) => degrees * Math.PI / 180
// The same directions as the rotateX, rotateY and rotation fields.
function rotX(degrees: number): Matrix {
  const [s, c] = [Math.sin(radians(degrees)), Math.cos(radians(degrees))]
  return [[1, 0, 0], [0, c, -s], [0, s, c]]
}
function rotY(degrees: number): Matrix {
  const [s, c] = [Math.sin(radians(degrees)), Math.cos(radians(degrees))]
  return [[c, 0, s], [0, 1, 0], [-s, 0, c]]
}
function rotZ(degrees: number): Matrix {
  const [s, c] = [Math.sin(radians(degrees)), Math.cos(radians(degrees))]
  return [[c, -s, 0], [s, c, 0], [0, 0, 1]]
}

const mix = (a: number, b: number, p: number) => p === 1 ? b : a + (b - a) * p
const mix3 = (a: Vec, b: Vec, p: number) => a.map((v, i) => mix(v, b[i], p)) as Vec
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const progress = (frame: number, at: number, frames: number, ease: Easing = easings.travel) =>
  ease(clamp((frame - at) / frames))
const round = (v: number, digits = 3) => Number(v.toFixed(digits)) || 0

/** Repeatable noise in [0, 1). */
function noise(seed: number, i: number, k: number) {
  let h = Math.imul(seed + 1, 374761393) ^ Math.imul(i + 1, 668265263) ^ Math.imul(k + 1, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

function positive(values: Record<string, number>) {
  for (const [name, value] of Object.entries(values)) {
    if (!(value > 0 && value < Infinity)) throw new RangeError(`${name} must be positive and finite`)
  }
}
function whole(values: Record<string, number>, min: number, max = Infinity) {
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(`${name} must be an integer ${max === Infinity ? `of at least ${min}` : `from ${min} to ${max}`}`)
    }
  }
}

// ---- Geometry ----

function outline(w: number, h: number, radius: number): [number, number][] {
  if (!radius) return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
  const steps = 5
  const points: [number, number][] = []
  for (const [corner, [sx, sy]] of [[-1, -1], [1, -1], [1, 1], [-1, 1]].entries()) {
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI * (1 + corner / 2 + i / steps / 2)
      points.push([sx * (w / 2 - radius) + Math.cos(a) * radius, sy * (h / 2 - radius) + Math.sin(a) * radius])
    }
  }
  return points
}

/** Join equal rings of points, from back to front, and cap both ends. */
function loft(rings: Vec[][]): Solid {
  const n = rings[0].length
  const faces = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => (rings.length - 1) * n + i)]
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      faces.push([r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i])
    }
  }
  return { vertices: rings.flat(), faces }
}

/** A plate with rounded corners and a chamfer around both faces. */
function slab(w: number, h: number, d: number, radius = 0, bevel = 0): Solid {
  const edge = Math.min(bevel, d * 0.45, Math.min(w, h) * 0.2)
  // The inner outline keeps its own rounding, so corresponding edges stay parallel.
  const r = radius ? Math.min(Math.max(radius, edge * 1.5), Math.min(w, h) * 0.45) : 0
  const ring = (inset: number, z: number): Vec[] =>
    outline(w - 2 * inset, h - 2 * inset, r && r - inset).map(([x, y]) => [x, y, z])
  return loft(edge
    ? [ring(edge, -d / 2), ring(0, edge - d / 2), ring(0, d / 2 - edge), ring(edge, d / 2)]
    : [ring(0, -d / 2), ring(0, d / 2)])
}

/** A turned disc facing the viewer. Each ring is [radius, z]. */
function lathe(sides: number, rings: [radius: number, z: number][]): Solid {
  return loft(rings.map(([r, z]) => Array.from({ length: sides }, (_, i): Vec => {
    const a = i / sides * 2 * Math.PI
    return [Math.cos(a) * r, Math.sin(a) * r, z]
  })))
}

/** An eight-sided brilliant, 2 × size across. */
function brilliant(size: number): Solid {
  const n = 8
  const ring = (r: number, y: number, twist: number) => Array.from({ length: n }, (_, i): Vec => {
    const a = (i + twist) / n * 2 * Math.PI
    return [Math.cos(a) * r * size, y * size, Math.sin(a) * r * size]
  })
  const vertices = [...ring(0.56, -0.42, 0), ...ring(0.84, -0.25, 0.5), ...ring(1, -0.04, 0), ...ring(1, 0.04, 0),
    ...ring(0.55, 0.5, 0.5), [0, 0.95 * size, 0] as Vec]
  const faces = [Array.from({ length: n }, (_, i) => i)]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const strip = (upper: number, lower: number) => {
      // `upper` sits half a step behind `lower`.
      faces.push([upper + i, upper + j, lower + i], [upper + j, lower + i, lower + j])
    }
    strip(0, n)
    // Read upward, so the untwisted girdle leads again.
    strip(2 * n, n)
    faces.push([2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i])
    strip(3 * n, 4 * n)
    faces.push([4 * n + i, 4 * n + j, 5 * n])
  }
  return { vertices, faces }
}

function shard(length: number, width: number, sides: number, lean: number): Solid {
  const ring = (y: number, r: number) => Array.from({ length: sides }, (_, i): Vec => {
    const a = i / sides * 2 * Math.PI
    return [Math.cos(a) * r, y, Math.sin(a) * r * 0.7]
  })
  const [top, low] = [mix(-0.3, 0, lean), mix(0, 0.25, lean)]
  const vertices: Vec[] = [[0, -length / 2, 0], ...ring(top * length, width / 2), ...ring(low * length, width / 2),
    [0, length / 2, 0]]
  const faces: number[][] = []
  for (let i = 0; i < sides; i++) {
    const [a, b] = [1 + i, 1 + (i + 1) % sides]
    faces.push([0, a, b], [a, b, b + sides, a + sides], [a + sides, b + sides, 2 * sides + 1])
  }
  return { vertices, faces }
}

/** Print marks on the front (z = depth / 2) of a w × h surface. */
function print(marks: Mark[], w: number, h: number, depth: number): Piece[] {
  return marks.map(mark => {
    positive({ 'mark.width': mark.width, 'mark.height': mark.height })
    if (mark.x < 0 || mark.y < 0 || mark.x + mark.width > w || mark.y + mark.height > h) {
      throw new RangeError('A mark extends past its surface')
    }
    const radius = Math.min(mark.radius ?? 0, Math.min(mark.width, mark.height) * 0.49)
    const points = outline(mark.width, mark.height, radius).map(([x, y]): Vec =>
      [x + mark.x + mark.width / 2 - w / 2, y + mark.y + mark.height / 2 - h / 2, depth / 2])
    return { solid: { vertices: points, faces: [points.map((_, i) => i)] }, fill: mark.fill }
  })
}

// ---- Baking ----

function bounds(vertices: Vec[]) {
  const low = [0, 1, 2].map(i => Math.min(...vertices.map(v => v[i]))) as Vec
  const high = [0, 1, 2].map(i => Math.max(...vertices.map(v => v[i]))) as Vec
  return { center: mix3(low, high, 0.5), half: minus(high, low).map(v => v / 2) as Vec }
}

/** Angles for turn = rotZ(roll) · rotX(x) · rotY(y), nearest to the given ones. */
function angles(turn: Matrix, near: Vec): Vec {
  const deg = 180 / Math.PI
  const x = Math.asin(Math.max(-1, Math.min(1, turn[2][1]))) * deg
  const level = Math.hypot(turn[0][1], turn[1][1]) > 1e-6
  // Looking straight along the axis, y and roll do the same thing. Keep y.
  const y = level ? Math.atan2(-turn[2][0], turn[2][2]) * deg : near[1]
  const rest = level ? turn : times(turn, rotY(-y))
  const roll = level ? Math.atan2(-turn[0][1], turn[1][1]) * deg : Math.atan2(rest[1][0], rest[0][0]) * deg
  const wrap = (v: number, target: number) => v + 360 * Math.round((target - v) / 360)
  const options = [[x, y, roll], [180 - x, y + 180, roll + 180]].map(option => option.map((v, i) => wrap(v, near[i])) as Vec)
  const cost = (option: Vec) => option.reduce((sum, v, i) => sum + Math.abs(v - near[i]), 0)
  return cost(options[0]) <= cost(options[1]) + 1e-6 ? options[0] : options[1]
}

/** A stretch of frames that shares one set of vertices. */
interface Take { from: number, end: number, base: Matrix, turns: Vec[] }

/** Vanta lights a mesh before it applies `rotation`, so roll skews the light.
 * Remodel the part in a new base pose whenever the roll would start to show. */
function takes(poses: Pose[], whole: boolean, spins = false): Take[] {
  const result: Take[] = []
  for (let end = poses.length; end > 0;) {
    const base = spins ? identity : poses[end - 1].turn
    const back = flip(base)
    const turns: Vec[] = []
    let near: Vec = [0, 0, 0]
    let from = end
    while (from > 0) {
      const next = angles(times(poses[from - 1].turn, back), near)
      if (!whole && from < end && (Math.abs(next[2]) > 6 || Math.abs(next[0]) > 60)) break
      turns.unshift(near = next)
      from--
    }
    // The frame after the last one, for output at a higher frame rate.
    if (end < poses.length) turns.push(angles(times(poses[end].turn, back), turns[turns.length - 1]))
    result.unshift({ from, end, base, turns })
    end = from
  }
  return result
}

interface Block { corners: Vec[], axes: Matrix, center: Vec, half: Vec, screen: [number, number, number, number] }

/** 1 when b covers a, -1 when a covers b, 0 when they are apart on screen. */
function covers(a: Block, b: Block, camera: number) {
  if (a.screen[0] >= b.screen[2] || b.screen[0] >= a.screen[2] || a.screen[1] >= b.screen[3] || b.screen[1] >= a.screen[3]) return 0
  // Whatever shares the camera's side of a separating plane is in front.
  for (const [body, other, result] of [[a, b, 1], [b, a, -1]] as const) {
    for (let axis = 0; axis < 3; axis++) {
      for (const side of [1, -1]) {
        const n = body.axes[axis].map(v => v * side) as Vec
        const level = dot(n, body.center) + body.half[axis]
        if (other.corners.every(p => dot(n, p) >= level - 0.05)) return n[2] * camera > level ? result : -result
      }
    }
  }
  return a.center[2] <= b.center[2] ? 1 : -1
}

/** Pose parts under one camera and write them as mesh layers in paint order.
 * Vanta never sorts layers, so the order gets a new group when it must change. */
function stage(box: ObjectBox, parts: Part[], extra: Layer[] = []): Group {
  const { id, width, height, frames, lens = 8 } = box
  positive({ width, height, lens })
  whole({ frames }, 1)
  const camera = lens * Math.max(width, height)
  const poses = parts.map(part => Array.from({ length: frames }, (_, f) => part.pose(f)))
  const alphas = parts.map(part => Array.from({ length: frames }, (_, f) => round(clamp(part.opacity?.(f) ?? 1))))

  const tracks = parts.map((part, p) => {
    const body = bounds(part.pieces[0].solid.vertices)
    // A gradient is fitted to the vertices, so it needs the same ones throughout.
    const whole = part.spins || part.pieces.some(piece => typeof piece.fill !== 'string')
    return takes(poses[p], whole, part.spins).map(({ from, end, base, turns }) => ({ from, end, pieces: part.pieces.map((piece, k) => {
      const back = flip(base)
      const vertices = piece.solid.vertices.map(v => apply(base, v))
      const { center, half } = bounds(vertices)
      const size = half.map(v => v < 5e-4 ? 0 : round(v * 2, 4)) as Vec
      const local = vertices.map(v => minus(v, center).map((c, i) => size[i] ? round(c, 5) : 0) as Vec)
      const flat = piece.solid.faces.length === 1
      let normal: Vec = [0, 0, 0]
      if (flat) {
        const [a, b] = piece.solid.vertices
        const c = piece.solid.vertices[piece.solid.vertices.length >> 1]
        normal = cross(minus(b, a), minus(c, a))
        if (dot(normal, minus(a, body.center)) < 0) normal = normal.map(v => -v) as Vec
      }
      const keys = turns.map((angle, i) => {
        const { at, turn } = poses[p][from + i]
        const [x, y, z] = add(at, apply(turn, apply(back, center)))
        const distance = camera - z
        if (distance < 0.625 * Math.hypot(...size)) throw new RangeError(`"${id}" comes too close to the camera. Raise lens`)
        const scale = camera / distance
        // A mesh is drawn about its own axis. Line up its front face exactly.
        const near = k ? 0 : turn[2][2] * body.half[2]
        const shift = camera / (distance - near)
        const visible = !flat || !k || dot(apply(turn, normal), minus([0, 0, camera], [x, y, z])) > 0
        return {
          x: width / 2 + x * shift - size[0] / 2, y: height / 2 + y * shift - size[1] / 2,
          scale, perspective: distance, rotateX: angle[0], rotateY: angle[1], rotation: angle[2],
          opacity: visible ? alphas[p][from + i] : 0,
        }
      })
      return { piece, size, local, keys }
    }) }))
  })

  const blocks = (f: number) => parts.map((part, p): Block => {
    const { at, turn } = poses[p][f]
    const { center, half } = bounds(part.pieces[0].solid.vertices)
    const middle = add(at, apply(turn, center))
    const axes = flip(turn)
    const corners = Array.from({ length: 8 }, (_, i) => add(middle,
      apply(turn, half.map((v, axis) => i >> axis & 1 ? v : -v) as Vec)))
    const shown = corners.map(([x, y, z]) => [x, y].map(v => v * camera / (camera - z)))
    const [xs, ys] = [0, 1].map(i => shown.map(v => v[i]))
    return { corners, axes, center: middle, half, screen: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
  })

  const runs: { from: number, order: number[] }[] = []
  for (let f = 0; f < frames; f++) {
    const list = blocks(f)
    const behind = parts.map(() => new Set<number>())
    for (let a = 0; a < parts.length; a++) {
      if (!alphas[a][f]) continue
      for (let b = a + 1; b < parts.length; b++) {
        if (!alphas[b][f]) continue
        const result = covers(list[a], list[b], camera)
        if (result) result > 0 ? behind[b].add(a) : behind[a].add(b)
      }
    }
    const previous = runs.at(-1)?.order
    if (previous) {
      const rank = new Map(previous.map((p, i) => [p, i]))
      if (behind.every((set, p) => [...set].every(other => rank.get(other)! < rank.get(p)!))) continue
    }
    const left = parts.map((_, p) => p).sort((a, b) => list[a].center[2] - list[b].center[2])
    const order: number[] = []
    while (left.length) {
      const next = left.findIndex(p => !left.some(other => behind[p].has(other)))
      order.push(...left.splice(Math.max(0, next), 1))
    }
    runs.push({ from: f, order })
  }

  const children = runs.map(({ from, order }, run): Group => {
    const end = runs[run + 1]?.from ?? frames
    const layers = order.flatMap(p => tracks[p].flatMap((take, t) => take.pieces.flatMap(({ piece, size, local, keys }, k): Mesh[] => {
      // Write only the frames where this piece can be seen.
      const shown = (f: number) => keys[f - take.from].opacity > 0
      let [first, stop] = [Math.max(from, take.from), Math.min(end, take.end)]
      while (first < stop && !shown(first)) first++
      while (first < stop && !shown(stop - 1)) stop--
      if (first >= stop) return []
      if (first > Math.max(from, take.from)) first--
      const slice = keys.slice(first - take.from, stop - take.from + 1)
      const scalar = (name: keyof typeof slice[0], digits = 3): Scalar => {
        const values = slice.map((key, i): [number, number] => [i, round(key[name], digits)])
        const kept = values.filter(([, v], i) => !i || i === values.length - 1 || values[i - 1][1] !== v || values[i + 1][1] !== v)
        return kept.every(([, v]) => v === kept[0][1]) ? kept[0][1] : { keyframes: kept }
      }
      const opacity = scalar('opacity')
      return [{
        id: `${id}-${run}-${parts[p].id}-${t}${k ? '-' + k : ''}`, type: 'mesh',
        ...first > from && { start: first - from }, ...stop < frames && { duration: stop - first },
        width: size[0] || 0.001, height: size[1] || 0.001, depth: size[2], vertices: local, faces: piece.solid.faces,
        x: scalar('x'), y: scalar('y'), scale: scalar('scale', 5), perspective: scalar('perspective'),
        rotateX: scalar('rotateX'), rotateY: scalar('rotateY'), rotation: scalar('rotation'),
        ...opacity !== 1 && { opacity }, fill: piece.fill,
        ...piece.stroke && { stroke: piece.stroke, strokeWidth: piece.strokeWidth ?? 1 },
      }]
    })))
    return { id: `${id}-${run}`, type: 'group', start: from, ...run < runs.length - 1 && { duration: end - from }, children: layers }
  })
  return {
    id, type: 'group', width, height, x: box.x ?? 0, y: box.y ?? 0,
    ...box.start !== undefined && { start: box.start }, ...box.shadow && { shadow: box.shadow },
    children: [...children, ...extra],
  }
}

// ---- Objects ----

export interface DeviceTurnOptions extends ObjectBox {
  /** Outer size of the device. */
  device: { width: number, height: number, depth?: number, radius?: number, bezel?: number }
  colors: { body: Fill, screen: Fill, edge?: string }
  /** Interface parts, in screen pixels. They float above the glass and settle onto it. */
  blocks?: (Mark & { lift?: number })[]
  /** Opening angle in degrees. Default { x: -24, y: -42, roll: 8 }. */
  from?: { x?: number, y?: number, roll?: number }
  at?: number
  /** Length of the turn. Default 48. */
  turn?: number
  /** Real interface layers, in screen pixels. They fade in once the screen faces the viewer. */
  content?: Layer[]
}

/** A thin phone, tablet or display that turns to face the viewer while its interface assembles. */
export function deviceTurn(options: DeviceTurnOptions): Group {
  const { device, colors, blocks = [], from = {}, at = 0, turn = 48, content } = options
  const { width: w, height: h, depth = Math.min(w, h) * 0.055, radius = Math.min(w, h) * 0.1, bezel = Math.min(w, h) * 0.035 } = device
  positive({ 'device.width': w, 'device.height': h, 'device.depth': depth, 'screen width': w - 2 * bezel, 'screen height': h - 2 * bezel })
  whole({ at }, 0)
  whole({ turn }, 1)
  const [sw, sh] = [w - 2 * bezel, h - 2 * bezel]
  const { x = -24, y = -42, roll = 8 } = from
  const view = (f: number) => {
    const p = 1 - progress(f, at, turn)
    return times(rotZ(roll * p), rotX(x * p), rotY(y * p))
  }
  // The screen plane is the pivot, so content lands at its exact size.
  const pose = (offset: (f: number) => Vec) => (f: number): Pose => {
    const m = view(f)
    return { at: apply(m, offset(f)), turn: m }
  }
  const screen = print([{ x: bezel, y: bezel, width: sw, height: sh, fill: colors.screen, radius: Math.max(0, radius - bezel) }], w, h, depth)
  const parts: Part[] = [{
    id: 'body', pose: pose(() => [0, 0, -depth / 2]),
    pieces: [{ solid: slab(w, h, depth, radius, depth * 0.22), fill: colors.body, stroke: colors.edge }, ...screen],
  }]
  for (const [i, block] of blocks.entries()) {
    const { lift = Math.min(w, h) * (0.12 + 0.05 * (i % 3)) } = block
    const [piece] = print([block], sw, sh, 0)
    const thick = Math.max(1, Math.min(w, h) * 0.008)
    const { center } = bounds(piece.solid.vertices)
    const delay = at + turn * (0.3 + 0.25 * i / Math.max(1, blocks.length - 1))
    parts.push({
      id: 'block' + i,
      pieces: [{ solid: slab(block.width, block.height, thick, Math.min(block.radius ?? 0, Math.min(block.width, block.height) * 0.45)), fill: block.fill }],
      pose: pose(f => [center[0], center[1], thick / 2 + lift * (1 - progress(f, delay, turn * 0.45))]),
    })
  }
  const landed = Math.round(at + turn * 0.92)
  return stage(options, parts, content && [{
    id: options.id + '-content', type: 'group', start: landed, clip: true,
    x: (options.width - sw) / 2, y: (options.height - sh) / 2, width: sw, height: sh,
    opacity: { keyframes: [[0, 0], [Math.max(1, Math.round(turn * 0.12)), 1]] }, children: content,
  }])
}

export interface TileTransitionOptions extends ObjectBox {
  /** Tile colors, repeated along the diagonal. */
  colors: string[]
  columns?: number
  rows?: number
  /** Shown until the tiles close. */
  outgoing?: Layer[]
  /** Shown from the moment they are closed. */
  incoming?: Layer[]
  /** Corner or side where the wave starts. Default 'left'. */
  from?: 'left' | 'right' | 'top-left' | 'bottom-right' | 'center'
  axis?: 'x' | 'y'
  depth?: number
}

/** Solid tiles turn in a wave to cover one scene, then turn on to uncover the next. */
export function tileTransition(options: TileTransitionOptions): Group {
  const { id, width, height, frames, colors, columns = 8, rows = Math.max(1, Math.round(columns * height / width)),
    from = 'left', axis = 'y', outgoing = [], incoming = [] } = options
  whole({ columns, rows }, 1, 24)
  whole({ frames }, 12)
  if (!colors.length) throw new RangeError('colors must not be empty')
  const [w, h] = [width / columns, height / rows]
  const depth = options.depth ?? Math.min(w, h) * 0.12
  positive({ depth })
  const last = frames - 1
  const middle = Math.round(last / 2)
  const single = middle * 0.55
  const parts: Part[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const u = columns > 1 ? column / (columns - 1) : 0
      const v = rows > 1 ? row / (rows - 1) : 0
      const order = { left: u, right: 1 - u, 'top-left': (u + v) / 2, 'bottom-right': 1 - (u + v) / 2,
        center: Math.hypot(u - 0.5, v - 0.5) / Math.SQRT1_2 }[from]
      const enter = order * (middle - 1 - single)
      const leave = middle + 1 + order * (last - middle - 1 - single)
      const rest: Vec = [(column + 0.5) * w - width / 2, (row + 0.5) * h - height / 2, -depth / 2]
      parts.push({
        id: `tile-${column}-${row}`, spins: true,
        pieces: [{ solid: slab(w, h, depth), fill: colors[(column + row) % colors.length] }],
        pose: f => {
          const angle = -90 * (1 - progress(f, enter, single, easings.enter)) + 90 * progress(f, leave, single, easings.exit)
          return { at: rest, turn: axis === 'y' ? rotY(angle) : rotX(angle) }
        },
        opacity: f => Math.min(clamp((f - enter) / 3), clamp((leave + single - f) / 3)),
      })
    }
  }
  const tiles = stage({ id: id + '-tiles', width, height, frames, lens: options.lens }, parts)
  const scene = (name: string, start: number, duration: number | undefined, children: Layer[]): Group =>
    ({ id: `${id}-${name}`, type: 'group', start, ...duration && { duration }, width, height, children })
  return {
    id, type: 'group', width, height, x: options.x ?? 0, y: options.y ?? 0, clip: true,
    ...options.start !== undefined && { start: options.start }, ...options.shadow && { shadow: options.shadow },
    children: [
      ...outgoing.length ? [scene('outgoing', 0, middle, outgoing)] : [],
      ...incoming.length ? [scene('incoming', middle, undefined, incoming)] : [],
      { ...tiles, duration: frames },
    ],
  }
}

export interface CubeMarkOptions extends ObjectBox {
  /** The mark as text rows. Any character except a space or a dot is a block. */
  pattern: string[]
  /** One color, or a color for each character in the pattern. */
  colors: string | Record<string, string>
  /** Side of one block in pixels. Defaults to fit the box. */
  cell?: number
  /** Gap between landed blocks as a fraction of the cell. Default 0. */
  gap?: number
  /** Frames held as a cube. Default 12. */
  hold?: number
}

/** A packed cube bursts apart and its blocks land, face on, as a pixel mark. */
export function cubeMark(options: CubeMarkOptions): Group {
  const { width, height, frames, pattern, colors, gap = 0, hold = 12 } = options
  whole({ hold }, 0)
  whole({ frames }, hold + 20)
  if (!(gap >= 0 && gap < 0.9)) throw new RangeError('gap must be from 0 to 0.9')
  const cells = pattern.flatMap((line, y) => [...line].flatMap((key, x) => /[ .]/.test(key) ? [] : [{ x, y, key }]))
  whole({ 'the number of blocks': cells.length }, 1, 80)
  const columns = Math.max(...pattern.map(line => line.length))
  const side = options.cell ?? Math.min(width / columns, height / pattern.length) * 0.8
  positive({ cell: side })
  const size = side * (1 - gap)
  const n = Math.ceil(Math.cbrt(cells.length) - 1e-9)
  // Fill a partial cube from the bottom up.
  const span = frames - 1 - hold
  const burst = hold + span * 0.2
  const look = (f: number, land: number) => times(rotX(-32 * (1 - land)), rotY(mix(-45 + 25 * f / frames, 0, land)))
  const slots = cells.map((_, i) => {
    const packed = [i % n, n - 1 - Math.floor(i / n / n), Math.floor(i / n) % n].map(v => (v - (n - 1) / 2) * size) as Vec
    const reach = Math.hypot(...packed) || 1
    const scatter = packed.map((v, k) => v * 1.9 + (v / reach + (noise(3, i, k) - 0.5) * 0.7) * side) as Vec
    return { packed, scatter, seen: apply(look(burst, 0), scatter) }
  })
  const targets = cells.map(({ x, y }): Vec => [(x + 0.5 - columns / 2) * side, (y + 0.5 - pattern.length / 2) * side, -size / 2])
  // Send each block to a nearby cell, so their paths stay apart.
  const pairs = slots.flatMap(({ seen }, i) => targets.map((to, j) => ({ i, j, far: Math.hypot(seen[0] - to[0], seen[1] - to[1]) })))
  const goal = new Map<number, number>()
  const taken = new Set<number>()
  for (const { i, j } of pairs.sort((a, b) => a.far - b.far)) {
    if (goal.has(i) || taken.has(j)) continue
    goal.set(i, j)
    taken.add(j)
  }
  return stage(options, slots.map(({ packed, scatter }, i): Part => {
    const { key } = cells[goal.get(i)!]
    const landed = targets[goal.get(i)!]
    const fill = typeof colors === 'string' ? colors : colors[key]
    if (!fill) throw new RangeError(`There is no color for "${key}"`)
    const delay = burst + noise(3, i, 5) * span * 0.18
    const quarter = noise(3, i, 6) < 0.5 ? 90 : -90
    return {
      id: 'cell' + i, pieces: [{ solid: slab(size, size, size, 0, gap ? size * 0.06 : 0), fill }],
      pose: f => {
        const out = progress(f, hold, span * 0.34, easings.enter)
        const land = progress(f, delay, frames - 1 - delay - span * 0.08)
        const view = look(f, land)
        const spin = times(rotX(quarter * (1 - land) * out), rotY(quarter * (1 - land) * out))
        return { at: mix3(apply(view, mix3(packed, scatter, out)), landed, land), turn: times(view, spin) }
      },
    }
  }))
}

export interface GemOrbitOptions extends ObjectBox {
  colors: { gem: Fill, shards: string[], edge?: string }
  /** Radius of the gem. Defaults to 24% of the shorter side. */
  size?: number
  /** Number of shards. Default 14. */
  shards?: number
  /** Orbit radius. Defaults to twice the gem's. */
  orbit?: number
  /** Whole turns over the clip, so an orbit loops. Default 1. */
  turns?: number
  /** 'gather' flies the shards in to orbit, 'burst' throws them out at the end. Default 'orbit'. */
  motion?: 'orbit' | 'gather' | 'burst'
  seed?: number
}

/** A turning brilliant-cut gem with shards passing in front of and behind it. */
export function gemOrbit(options: GemOrbitOptions): Group {
  const { width, height, frames, colors, shards = 14, turns = 1, motion = 'orbit', seed = 1 } = options
  const size = options.size ?? Math.min(width, height) * 0.24
  const orbit = options.orbit ?? size * 2
  positive({ size, orbit })
  whole({ shards }, 0, 40)
  whole({ seed }, 0)
  if (!Number.isInteger(turns)) throw new RangeError('turns must be an integer')
  if (shards && !colors.shards.length) throw new RangeError('colors.shards must not be empty')
  if (orbit < size * 1.3) throw new RangeError('orbit must clear the gem')
  const view = times(rotZ(-14), rotX(-20))
  const parts: Part[] = [{
    id: 'gem', spins: true,
    pieces: [{ solid: brilliant(size), fill: colors.gem, stroke: colors.edge, strokeWidth: Math.max(0.75, size * 0.007) }],
    pose: f => ({ at: [0, 0, 0], turn: times(rotZ(6), rotX(-22), rotY(360 * turns * f / frames)) }),
  }]
  for (let i = 0; i < shards; i++) {
    const r = (k: number) => noise(seed, i, k)
    const length = size * (0.16 + 0.3 * r(0) ** 2)
    const radius = orbit * (0.86 + 0.3 * r(1))
    const [lift, tilt, phase] = [(r(2) - 0.5) * size * 0.7, r(3) * 180, 360 * (i + 0.6 * r(4)) / shards]
    // A whole number of tumbles closes the loop.
    const tumble = turns * (r(5) < 0.5 ? 1 : 2)
    parts.push({
      id: 'shard' + i, spins: true,
      pieces: [{ solid: shard(length, length * (0.35 + 0.25 * r(6)), 4 + i % 3, r(7)), fill: colors.shards[i % colors.shards.length] }],
      pose: f => {
        const t = f / Math.max(1, frames - 1)
        const away = motion === 'gather' ? 1 - easings.enter(clamp((t - 0.12 * r(8)) / 0.6))
          : motion === 'burst' ? easings.exit(clamp((t - 0.6 - 0.08 * r(8)) / 0.32)) : 0
        const angle = phase + 360 * turns * f / frames
        const reach = radius * (1 + 2.2 * away)
        return {
          at: apply(view, [Math.cos(radians(angle)) * reach, lift * (1 + 5 * away), Math.sin(radians(angle)) * reach]),
          turn: times(rotZ(tilt), rotX(30), rotY(360 * tumble * f / frames)),
        }
      },
      opacity: motion === 'gather' ? f => clamp(f / 8) : undefined,
    })
  }
  return stage(options, parts)
}

export interface DocumentDeckOptions extends ObjectBox {
  page: { width: number, height: number, radius?: number }
  /** Front page first. Marks are in page pixels. */
  pages: { fill: Fill, marks?: Mark[] }[]
  /** Page outline. It keeps pale sheets apart. */
  edge?: string
  at?: number
  /** Frames for the whole spread. Default 42. */
  spread?: number
  /** Distance between spread pages. Defaults to 22% of the page width. */
  spacing?: number
  /** Bring the front page forward, flat to the viewer, at this frame. */
  present?: number
}

/** A pile of printed pages lifts off the table and opens into a deep, readable stack. */
export function documentDeck(options: DocumentDeckOptions): Group {
  const { page, pages, edge, at = 0, spread = 42, present, frames } = options
  const { width: w, height: h, radius = 0 } = page
  const spacing = options.spacing ?? w * 0.22
  positive({ 'page.width': w, 'page.height': h, spacing })
  whole({ 'the number of pages': pages.length }, 1, 24)
  whole({ at }, 0)
  whole({ spread }, 1)
  if (present !== undefined) whole({ present }, at + spread)
  const thick = Math.max(1, w * 0.006)
  const middle = (pages.length - 1) / 2
  return stage(options, pages.map(({ fill, marks = [] }, i): Part => {
    const jitter = (noise(7, i, 0) - 0.5) * 5
    const depth = middle - i
    return {
      id: 'page' + i,
      pieces: [{ solid: slab(w, h, thick, radius), fill, stroke: edge }, ...print(marks, w, h, thick)],
      pose: f => {
        const tilt = progress(f, at, spread * 0.8)
        const open = progress(f, at + spread * 0.25 * i / pages.length, spread * 0.75, easings.enter)
        const drift = Math.sin(f / Math.max(60, frames) * Math.PI) * 4
        const view = times(rotX(mix(62, -9, tilt)), rotY(mix(0, -36, tilt) + drift * tilt), rotZ(mix(-28, 0, tilt)))
        const stacked: Vec = [0, 0, depth * thick * 1.6]
        const opened: Vec = [-depth * spacing * 0.7, depth * spacing * 0.12, depth * spacing]
        const pose = { at: apply(view, mix3(stacked, opened, open)), turn: times(view, rotZ(jitter * (1 - open))) }
        if (present === undefined) return pose
        // The other pages make room beside it.
        if (i) return { ...pose, at: add(pose.at, [w * 0.5 * progress(f, present, 24), 0, 0]) }
        // Unwind the view itself, so the page turns without a kink.
        const p = progress(f, present, 24)
        return {
          at: mix3(pose.at, [-w * 0.55, 0, Math.max(pose.at[2], spacing * (middle + 1.2) + w * 0.4)], p),
          turn: times(rotX(mix(mix(62, -9, tilt), 0, p)), rotY(mix(mix(0, -36, tilt) + drift * tilt, 0, p)),
            rotZ((mix(-28, 0, tilt) + jitter * (1 - open)) * (1 - p))),
        }
      },
    }
  }))
}

export interface PackageUnfoldOptions extends ObjectBox {
  /** Size of the closed carton. */
  carton: { width: number, height: number, depth: number }
  colors: { outside: Fill, inside: Fill, product: Fill, edge?: string }
  /** Printed on the front panel, in panel pixels. */
  label?: Mark[]
  /** The object that rises out. Default 'gem'. */
  product?: 'gem' | 'cube' | 'device' | 'none'
  at?: number
  /** Let the walls fall flat after the product is clear. Default true. */
  unfold?: boolean
}

/** A carton opens flap by flap, the product rises, and the walls fold down flat. */
export function packageUnfold(options: PackageUnfoldOptions): Group {
  const { carton: { width: w, height: h, depth: d }, colors, label = [], product = 'gem', at = 0, unfold = true, frames } = options
  positive({ 'carton.width': w, 'carton.height': h, 'carton.depth': d })
  whole({ at }, 0)
  whole({ frames }, at + 40)
  // Parallel projection keeps every hinge closed.
  const box = { ...options, lens: options.lens ?? 400 }
  const thick = Math.min(w, h, d) * 0.018
  const span = frames - 1 - at
  const view = (f: number) => times(rotX(-28), rotY(mix(-38, -26, progress(f, at, span))))
  const place = (f: number, spot: Vec, turn: Matrix): Pose => {
    const v = view(f)
    return { at: apply(v, spot), turn: times(v, turn) }
  }
  const drop = h * 0.32
  const panel = (id: string, pw: number, ph: number, pose: Part['pose'], marks: Mark[] = []): Part => {
    const inner = print([{ x: 0, y: 0, width: pw, height: ph, fill: colors.inside }], pw, ph, -thick)
    return { id, pose, pieces: [{ solid: slab(pw, ph, thick), fill: colors.outside, stroke: colors.edge },
      ...inner, ...print(marks, pw, ph, thick)] }
  }
  const floor: Vec = [0, h / 2 + drop, 0]
  const parts = [panel('base', w, d, f => place(f, floor, rotX(-90)))]
  for (const [k, name] of ['front', 'right', 'back', 'left'].entries()) {
    const long = k % 2 === 0
    const [pw, out] = long ? [w, d / 2] : [d, w / 2]
    const flap = d / 2 - thick
    const face = rotY(k * 90)
    const wall = (f: number) => {
      const fall = unfold ? -90 * progress(f, at + span * (0.62 + 0.03 * k), span * 0.28) : 0
      const turn = times(face, rotX(fall))
      const hinge = add(floor, apply(face, [0, -thick / 2, out]))
      return { turn, hinge, fall }
    }
    parts.push(panel(name, pw, h, f => {
      const { turn, hinge } = wall(f)
      return place(f, add(hinge, apply(turn, [0, -h / 2, -thick / 2])), turn)
    }, k ? [] : label))
    parts.push(panel(name + '-flap', pw - thick, flap, f => {
      const { turn, hinge, fall } = wall(f)
      const open = progress(f, at + span * (long ? 0.02 : 0.12) + (k > 1 ? 2 : 0), span * 0.24)
      const angle = mix(mix(90, -38, open), 0, -fall / 90)
      const own = times(turn, rotX(angle))
      const top = add(hinge, apply(turn, [0, -h, 0]))
      return place(f, add(top, apply(own, [0, -flap / 2, thick * mix(long ? 1.5 : 0.5, -0.5, open)])), own)
    }))
  }
  if (product !== 'none') {
    const size = Math.min(w * 0.38, d * 0.38, h * 0.45)
    const solid = product === 'gem' ? brilliant(size)
      : product === 'cube' ? slab(size * 1.25, size * 1.25, size * 1.25, 0, size * 0.1)
        : slab(size * 1.05, size * 1.8, size * 0.14, size * 0.18, size * 0.03)
    parts.push({
      id: 'product', spins: true,
      pieces: [{ solid, fill: colors.product, stroke: colors.edge }],
      pose: f => {
        const rise = progress(f, at + span * 0.28, span * 0.36)
        const grow = -(h + size) * 1.2 * rise
        const spot = apply(view(f), [0, h / 2 + drop - size * 1.1 + grow, 0])
        return { at: spot, turn: times(rotX(-28 + 12 * rise), rotY(-38 + 330 * progress(f, at + span * 0.28, span * 0.7))) }
      },
      // Hidden by the closed lid until the first flaps move.
      opacity: f => f > at ? 1 : 0,
    })
  }
  return stage(box, parts)
}

export interface DialOptions extends ObjectBox {
  /** From 0 to 1. */
  value: number
  from?: number
  colors: { base: Fill, knob: Fill, tick: string, active: string, pointer: string }
  /** Radius. Defaults to 40% of the shorter side. */
  radius?: number
  ticks?: number
  /** Degrees covered by the scale. Default 270. */
  sweep?: number
  at?: number
  /** Frames for the value to settle. Default 45. */
  settle?: number
  /** Resting view. Default { x: 34, y: -18 }; zero faces the viewer. */
  tilt?: { x?: number, y?: number }
}

/** A machined control dial. The knob turns to a value and lights the scale as it passes. */
export function dial(options: DialOptions): Group {
  const { value, from = 0, colors, width, height, ticks = 41, sweep = 270, at = 0, settle = 45, tilt = {} } = options
  const r = options.radius ?? Math.min(width, height) * 0.4
  positive({ radius: r })
  whole({ ticks }, 2, 73)
  whole({ at }, 0)
  whole({ settle }, 1)
  if (!(value >= 0 && value <= 1 && from >= 0 && from <= 1)) throw new RangeError('value and from must be from 0 to 1')
  if (!(sweep > 0 && sweep < 360)) throw new RangeError('sweep must be from 0 to 360')
  const { x = 34, y = -18 } = tilt
  const view = (f: number) => {
    const p = 1 - progress(f, at, settle * 1.2)
    return times(rotX(x + 14 * p), rotY(y - 22 * p))
  }
  const level = (f: number) => mix(from, value, progress(f, at + 4, settle))
  const angle = (share: number) => (share - 0.5) * sweep
  const place = (spot: Vec, turn: (f: number) => Matrix) => (f: number): Pose => {
    const v = view(f)
    const own = turn(f)
    return { at: apply(v, apply(own, spot)), turn: times(v, own) }
  }
  const thick = r * 0.14
  const tall = r * 0.34
  const knob = r * 0.5
  const parts: Part[] = [{
    id: 'base', pose: place([0, 0, 0], () => identity),
    pieces: [{ solid: lathe(72, [[r * 0.97, -thick / 2], [r, thick * -0.3], [r, thick * 0.25], [r * 0.965, thick / 2]]), fill: colors.base }],
  }, {
    id: 'knob', pose: place([0, 0, thick / 2 + tall / 2], f => rotZ(angle(level(f)))),
    pieces: [
      { solid: lathe(36, [[knob, -tall / 2], [knob * 0.95, tall * 0.36], [knob * 0.86, tall / 2]]), fill: colors.knob },
      ...print([{ x: knob * 0.95, y: knob * 0.2, width: knob * 0.1, height: knob * 0.46, fill: colors.pointer, radius: knob * 0.05 }], knob * 2, knob * 2, tall),
    ],
  }]
  for (let i = 0; i < ticks; i++) {
    const share = i / (ticks - 1)
    const major = i % 5 === 0
    const solid = slab(Math.min(r * 0.022, r * radians(sweep) / ticks * 0.4), r * (major ? 0.14 : 0.09), r * 0.03)
    const turn = rotZ(angle(share))
    const lit = (f: number) => level(f) >= share - 1e-9
    const spot: Vec = [0, -r * (major ? 0.83 : 0.855), thick / 2 + r * 0.015]
    parts.push({ id: 'tick' + i, pieces: [{ solid, fill: colors.tick }], pose: place(spot, () => turn), opacity: f => lit(f) ? 0 : 1 })
    parts.push({ id: 'lit' + i, pieces: [{ solid, fill: colors.active }], pose: place(spot, () => turn), opacity: f => lit(f) ? 1 : 0 })
  }
  return stage(options, parts)
}
