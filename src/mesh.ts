import type { SKRSContext2D } from '@napi-rs/canvas'
import { sample as sampleTS } from './time.js'
import type { Fill, Mesh } from './types.js'

type Point = [x: number, y: number, z: number]
type Color = [r: number, g: number, b: number, a: number]
type Paint = Color | { angle?: number, stops: [number, Color][] }

export interface Solid {
  /** Centered, with each nonflat axis one unit long. */
  vertices: Point[]
  /** Wound so that face normals point outward. */
  faces: number[][]
  paint: Paint
  opaque: boolean
}

/** A problem with one field of a mesh layer. */
export class MeshError extends Error {
  constructor(public code: 'invalid-mesh' | 'invalid-color', public field: string, message: string) {
    super(message)
  }
}

const cube: Pick<Required<Mesh>, 'vertices' | 'faces'> = {
  vertices: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
  faces: [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]],
}
// Allows for coordinates rounded to three decimals.
const tolerance = 2e-3
const ambient = 0.35
// From the upper left, in front of the solid.
const light = unit([-0.4, -0.65, 0.75])

function dot(a: Point, b: Point) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function cross(a: Point, b: Point): Point {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function unit(v: Point): Point {
  const length = Math.hypot(...v)
  return length > 1e-9 ? [v[0] / length, v[1] / length, v[2] / length] : [0, 0, 0]
}

function normal(points: Point[]) {
  const sum: Point = [0, 0, 0]
  for (let i = 2; i < points.length; i++) {
    const n = cross(minus(points[i - 1], points[0]), minus(points[i], points[0]))
    for (let axis = 0; axis < 3; axis++) sum[axis] += n[axis]
  }
  return unit(sum)
}

function topology(layer: Mesh): Pick<Solid, 'vertices' | 'faces'> {
  function fail(field: string, message: string): never {
    throw new MeshError('invalid-mesh', field, `Mesh "${layer.id}": ${message}`)
  }
  if (!layer.vertices !== !layer.faces) fail(layer.vertices ? 'vertices' : 'faces', 'set vertices and faces together')
  const source = layer.vertices ?? cube.vertices
  const axes = [0, 1, 2].map(axis => {
    const values = source.map(vertex => vertex[axis])
    const low = Math.min(...values)
    const size = Math.max(...values) - low
    if (!Number.isFinite(size)) fail('vertices', 'coordinates must be finite')
    return { middle: low + size / 2, size: size || 1 }
  })
  const vertices = source.map(vertex => axes.map(({ middle, size }, i) => (vertex[i] - middle) / size) as Point)

  const edges = new Map<string, number>()
  const used = new Set<number>()
  const list = layer.faces ?? cube.faces
  const faces = list.map((face, index) => {
    const field = 'faces/' + index
    if (face.length < 3) fail(field, 'a face needs at least three vertices')
    if (new Set(face).size !== face.length) fail(field, 'a face repeats a vertex')
    for (const i of face) {
      if (!vertices[i]) fail(field, `there is no vertex ${i}`)
      used.add(i)
    }
    const points = face.map(i => vertices[i])
    const n = normal(points)
    if (!dot(n, n)) fail(field, 'a face has no area')
    if (points.some(p => Math.abs(dot(n, minus(p, points[0]))) > tolerance)) fail(field, 'a face is not flat')
    points.forEach((from, i) => {
      const next = (i + 1) % face.length
      const inward = cross(n, minus(points[next], from))
      if (points.some(p => dot(inward, minus(p, from)) < -tolerance)) fail(field, 'a face is not convex')
      const key = [face[i], face[next]].sort((a, b) => a - b).join()
      edges.set(key, (edges.get(key) ?? 0) + 1)
    })
    // In a convex solid, every other vertex lies on one side of the face.
    const sides = vertices.map(p => dot(n, minus(p, points[0])))
    const outside = Math.max(...sides) > tolerance
    const inside = Math.min(...sides) < -tolerance
    if (outside && inside) fail(field, 'the solid is not convex')
    if (!outside && !inside && list.length > 1) fail(field, 'a flat mesh must have exactly one face')
    return outside ? face.toReversed() : face
  })
  if (!faces.length) fail('faces', 'there are no faces')
  if (used.size !== vertices.length) fail('vertices', 'every vertex must belong to a face')
  if (faces.length > 1 && [...edges.values()].some(count => count !== 2)) {
    fail('faces', 'the solid is not closed; each edge must join exactly two faces')
  }
  return { vertices, faces }
}

/** Check a layer and do the work that every frame can share. */
export function prepareMesh(layer: Mesh, swatch: SKRSContext2D): Solid {
  let opaque = true
  function color(css: string, field: string): Color {
    // An invalid assignment keeps the previous style, so the results differ.
    const [first, second] = ['#000', '#fff'].map(initial => {
      swatch.fillStyle = initial
      swatch.fillStyle = css
      return swatch.fillStyle
    })
    if (first !== second) throw new MeshError('invalid-color', field, `Invalid color "${css}"`)
    swatch.clearRect(0, 0, 1, 1)
    swatch.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = swatch.getImageData(0, 0, 1, 1).data
    if (a < 255) opaque = false
    return [r, g, b, a / 255]
  }
  const solid = topology(layer)
  const fill = layer.fill ?? '#c8ccd4'
  const paint: Paint = typeof fill === 'string' ? color(fill, 'fill') : {
    angle: fill.angle,
    stops: fill.stops.map(([at, css], i) => [at, color(css, `fill/stops/${i}/1`)]),
  }
  const covers = opaque
  if (layer.stroke !== undefined) color(layer.stroke, 'stroke')
  return { ...solid, paint, opaque: covers }
}

function shade(paint: Paint, amount: number): Fill {
  const css = ([r, g, b, a]: Color) => `rgba(${[r, g, b].map(v => Math.round(v * amount)).join()},${a})`
  if (Array.isArray(paint)) return css(paint)
  return { type: 'linear', angle: paint.angle, stops: paint.stops.map(([at, color]) => [at, css(color)]) }
}

/** Project the visible faces into the layer box. Convex solids need no depth
 * sort: once the back faces are gone, the rest cannot overlap. */
export function projectMesh(layer: Mesh, solid: Solid, w: number, h: number, time: number, sample = sampleTS) {
  const depth = Math.max(0, sample(layer.depth, time, Math.min(w, h)))
  // Keep the camera outside the solid at every angle.
  const camera = Math.max(sample(layer.perspective, time, 3 * Math.max(w, h, depth)), 0.625 * Math.hypot(w, h, depth))
  const ax = sample(layer.rotateX, time) * Math.PI / 180
  const ay = sample(layer.rotateY, time) * Math.PI / 180
  const [sx, cx, sy, cy] = [Math.sin(ax), Math.cos(ax), Math.sin(ay), Math.cos(ay)]
  const points = solid.vertices.map(([x, y, z]): Point => {
    x *= w
    y *= h
    z *= depth
    const back = z * cy - x * sy
    return [x * cy + z * sy, y * cx - back * sx, y * sx + back * cx]
  })
  const faces: { points: [x: number, y: number][], fill: Fill }[] = []
  for (const face of solid.faces) {
    const corners = face.map(i => points[i])
    const n = normal(corners)
    const facing = dot(n, minus([0, 0, camera], corners[0]))
    // A single face is a card, visible from both sides.
    if (!facing || (facing < 0 && solid.faces.length > 1)) continue
    const diffuse = Math.max(0, dot(n, light) * Math.sign(facing))
    faces.push({
      points: corners.map(([x, y, z]) => {
        const near = camera / (camera - z)
        return [w / 2 + x * near, h / 2 + y * near]
      }),
      fill: shade(solid.paint, ambient + (1 - ambient) * diffuse),
    })
  }
  return faces
}
