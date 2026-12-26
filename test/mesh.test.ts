import assert from 'node:assert/strict'
import test from 'node:test'
import type { Canvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import { loadProject, validateProject } from '../src/load.js'
import { tween } from '../src/time.js'
import type { Layer, Mesh, Project } from '../src/types.js'

function scene(...layers: Layer[]): Project {
  return { width: 200, height: 200, fps: 30, duration: 20, layers }
}

function box(props: Partial<Mesh> = {}): Mesh {
  return { type: 'mesh', id: 'box', x: 50, y: 50, width: 100, height: 100, fill: '#fff', ...props }
}

function pixel(canvas: Canvas, x: number, y: number) {
  return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
}

async function render(layer: Layer, frame = 0) {
  const project = scene(layer)
  validateProject(project)
  return (await prepare(project, '.')).draw(frame).canvas
}

// Lit width of one pixel row.
function span(canvas: Canvas, y: number) {
  const { data } = canvas.getContext('2d').getImageData(0, y, 200, 1)
  let count = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] > 20) count++
  return count
}

test('a box is centered and nearer faces look larger', async () => {
  const canvas = await render(box())
  // The front face is 50 px closer to a camera 300 px away.
  assert.ok(Math.abs(span(canvas, 100) - 120) <= 2)
  assert.ok(pixel(canvas, 42, 100)[0] > 20)
  assert.equal(pixel(canvas, 38, 100)[0], 0)
  assert.ok(span(await render(box({ perspective: 150 })), 100) > 140)
  // Impossible cameras are moved outside the solid.
  assert.ok(span(await render(box({ perspective: -10 })), 100) > 140)
})

test('turning tapers a card toward its far edge and lights each side', async () => {
  const card = box({ vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], faces: [[0, 1, 2, 3]], rotateY: 50 })
  const canvas = await render(card)
  const column = (x: number) => Array.from({ length: 200 }, (_, y) => pixel(canvas, x, y)[0]).filter(v => v > 20).length
  assert.ok(column(75) > column(125) + 5)
  assert.ok(span(await render({ ...card, rotateY: 180 }), 100) > 95)
  assert.equal(span(await render({ ...card, rotateY: 90 }), 100), 0)
  // Tipping the top edge back turns the face up, toward the light.
  const center = async (rotateX: number) => pixel(await render({ ...card, rotateY: 0, rotateX }), 100, 100)[0]
  assert.ok(await center(30) > await center(0))
  assert.ok(await center(0) > await center(-30))
})

test('neighboring faces leave no seams and fade as one solid', async () => {
  const layer = box({ rotateX: -25, rotateY: 40 })
  const solid = await render(layer)
  const faded = await render({ ...layer, opacity: 0.5 })
  for (let x = 60; x < 140; x++) {
    const value = pixel(solid, x, 100)[0]
    assert.ok(value > 80, `gap at ${x}`)
    assert.ok(Math.abs(pixel(faded, x, 100)[0] - value / 2) <= 2)
  }
})

test('animated rotation seeks deterministically', async () => {
  const { draw } = await prepare(scene(box({ rotateY: tween(0, 60, 10), rotateX: 20 })), '.')
  const first = Buffer.from(draw(5).canvas.data())
  assert.ok(!first.equals(draw(0).canvas.data()))
  assert.deepEqual(draw(5).canvas.data(), first)
  const held = Buffer.from(draw(12).canvas.data())
  assert.deepEqual(draw(19).canvas.data(), held)
})

test('face direction does not matter and gradients are supported', async () => {
  const vertices: Mesh['vertices'] = [[0, -1, 0], [-1, 1, 1], [1, 1, 1], [0, 1, -1]]
  const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 2, 3]]
  const props = {
    vertices, rotateY: 20,
    fill: { type: 'linear' as const, stops: [[0, 'red'], [1, 'blue']] as [number, string][] },
  }
  const canvas = await render(box({ ...props, faces }))
  const mixed = await render(box({ ...props, faces: faces.map((f, i) => i % 2 ? f.toReversed() : f) }))
  for (const x of [80, 100, 120]) assert.deepEqual(pixel(canvas, x, 120), pixel(mixed, x, 120))
  assert.ok(pixel(canvas, 70, 140)[0] > pixel(canvas, 130, 140)[0])
})

test('bad geometry is reported at its field instead of crashing', async () => {
  const corners: Mesh['vertices'] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const faces = [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]
  const cases: [Partial<Mesh>, string, RegExp][] = [
    [{ vertices: corners, faces: [...faces.slice(1), [0, 1, 9]] }, 'faces/3', /no vertex 9/],
    [{ vertices: corners, faces: faces.slice(1) }, 'faces', /not closed/],
    [{ vertices: corners, faces: [[0, 1, 1]] }, 'faces/0', /repeats/],
    [{ vertices: [...corners, [0.1, 0.1, 0.1]], faces }, 'vertices', /every vertex/],
    [{ vertices: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], faces: [[0, 1, 2]] }, 'faces/0', /no area/],
    [{ vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 1], [0, 1, 0]], faces: [[0, 1, 2, 3]] }, 'faces/0', /not flat/],
    [{ vertices: [[0, 0, 0], [4, 0, 0], [1, 1, 0], [0, 4, 0]], faces: [[0, 1, 2, 3]] }, 'faces/0', /not convex/],
    [{ vertices: [[0, 0, 0], [Infinity, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] }, 'vertices', /finite/],
    [{ vertices: corners }, 'vertices', /together/],
    [{ fill: 'oops' }, 'fill', /Invalid color/],
    [{ stroke: 'oops' }, 'stroke', /Invalid color/],
  ]
  for (const [props, field, message] of cases) {
    const { draw } = await prepare(scene({ type: 'group', id: 'g', children: [box(props)] }), '.')
    const { issues } = draw(0, undefined, true)
    assert.equal(issues[0].path, '/layers/0/children/0/' + field)
    assert.match(issues[0].message, message)
    assert.throws(() => draw(0), message)
  }
  assert.throws(() => validateProject(scene(box({ vertices: corners }))), /faces/)
})

test('degenerate sizes and group semantics are safe', async () => {
  for (const props of [{ depth: 0 }, { depth: -5 }, { width: 0 }]) await render(box({ ...props, rotateX: 30 }))
  const canvas = await render({
    type: 'group', id: 'half', width: 100, height: 200, clip: true, shadow: { color: 'red', x: 60 },
    children: [box({ stroke: 'lime', strokeWidth: 3 })],
  })
  assert.equal(pixel(canvas, 130, 100)[1], 0)
  assert.ok(pixel(canvas, 80, 100)[2] > 80)
})

test('the mesh example turns', async () => {
  const project = await loadProject('examples/mesh.json')
  const { draw } = await prepare(project, '.')
  const first = Buffer.from(draw(0).canvas.data())
  assert.ok(!first.equals(draw(project.duration - 1).canvas.data()))
})
