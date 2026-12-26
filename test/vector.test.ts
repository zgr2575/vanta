import assert from 'node:assert/strict'
import test from 'node:test'
import type { Canvas } from '@napi-rs/canvas'
import { loadProject, prepare, tween, validateProject, type Layer, type Project } from '@zgr2575/vanta'

function scene(...layers: Layer[]): Project {
  return { width: 100, height: 80, fps: 30, duration: 10, layers }
}

function pixel(canvas: Canvas, x: number, y: number) {
  return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
}

test('an animated path can seek backwards without mutating shared geometry', async () => {
  const d = 'M10 10H90'
  const { draw } = await prepare(scene(
    { type: 'path', id: 'route', d, stroke: 'red', strokeWidth: 4, strokeProgress: tween(0, 1, 8, 'linear') },
    { type: 'path', id: 'copy', d, y: 30, stroke: 'blue', strokeWidth: 4 },
  ), '.')
  const first = draw(4).canvas
  assert.deepEqual(pixel(first, 24, 10), [255, 0, 0, 255])
  assert.equal(pixel(first, 70, 10)[0], 0)
  assert.equal(pixel(first, 70, 30)[2], 255)
  const halfway = Buffer.from(first.data())
  assert.equal(pixel(draw(8).canvas, 70, 10)[0], 255)
  assert.equal(pixel(draw(0).canvas, 24, 10)[0], 0)
  assert.deepEqual(draw(4).canvas.data(), halfway)
})

test('a compound path fits the target box and keeps its cutout', async () => {
  const { draw } = await prepare(scene({
    type: 'path', id: 'window', d: 'M5 10H25V30H5Z M10 15H20V25H10Z',
    x: 20, y: 12, width: 60, height: 40, fill: 'white', fillRule: 'evenodd',
  }), '.')
  const { canvas, bounds } = draw(0, undefined, true)
  assert.equal(bounds[0].x, 20)
  assert.equal(bounds[0].width, 60)
  assert.equal(pixel(canvas, 18, 17)[0], 0)
  assert.equal(pixel(canvas, 75, 17)[0], 255)
  assert.equal(pixel(canvas, 50, 32)[0], 0)
})

test('gradients use the local box and a group casts one offset shadow', async () => {
  const { draw } = await prepare(scene({
    type: 'group', id: 'card', x: 10, y: 10, shadow: { color: 'lime', x: 40 },
    children: [{
      type: 'rect', id: 'tile', width: 20, height: 40,
      fill: { type: 'linear', angle: 90, stops: [[0, 'red'], [1, 'blue']] },
    }],
  }), '.')
  const { canvas } = draw(0)
  assert.ok(pixel(canvas, 20, 11)[0] > 230)
  assert.ok(pixel(canvas, 20, 48)[2] > 230)
  assert.deepEqual(pixel(canvas, 60, 30), [0, 255, 0, 255])
})

test('malformed paths and gradient paints report their source fields', async () => {
  const invalid = scene(
    { type: 'path', id: 'line', d: 'not a path' },
    { type: 'ellipse', id: 'sky', fill: { type: 'linear', stops: [[0, 'pink'], [1, 'oops']] } },
  )
  const { draw } = await prepare(invalid, '.')
  assert.deepEqual(draw(0, undefined, true).issues.map(issue => issue.path), [
    '/layers/0/d', '/layers/1/fill/stops/1/1',
  ])
  assert.throws(() => draw(0), /SVG path/)
  assert.throws(() => validateProject(scene({
    type: 'rect', id: 'box', fill: { type: 'linear', stops: [[0, 'red'], [2, 'blue']] },
  })), /stops\/1\/0/)
})

test('the vector example loads and changes over time', async () => {
  const project = await loadProject('examples/vector.json')
  const { draw } = await prepare(project, '.')
  const initial = Buffer.from(draw(0).canvas.data())
  assert.ok(!initial.equals(draw(project.duration - 1).canvas.data()))
})
