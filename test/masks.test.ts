import assert from 'node:assert/strict'
import test from 'node:test'
import type { Canvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import { validateProject } from '../src/load.js'
import { tween } from '../src/time.js'
import { holds } from '../src/timeline.js'
import type { Group, Project } from '../src/types.js'

function scene(group: Partial<Group>): Project {
  return { width: 80, height: 80, fps: 24, duration: 12, background: 'transparent', layers: [{
    type: 'group', id: 'window', x: 10, y: 10, width: 60, height: 60,
    children: [{ type: 'rect', id: 'paper', fill: 'red' }], ...group,
  }] }
}

function alpha(canvas: Canvas, x: number, y: number) {
  return canvas.getContext('2d').getImageData(x, y, 1, 1).data[3]
}

test('rounded masks use local time, clamp at half the short side and allow backward seeks', async () => {
  const project = scene({ start: 2, clipRadius: tween(0, 100, 6, 'linear') })
  validateProject(project)
  assert.deepEqual(holds(project, 2, 9), [])
  const { draw } = await prepare(project, '.')
  assert.equal(alpha(draw(2).canvas, 11, 11), 255)
  const circle = draw(8).canvas
  assert.equal(alpha(circle, 11, 11), 0)
  assert.equal(alpha(circle, 40, 11), 255)
  assert.equal(alpha(draw(2).canvas, 11, 11), 255)
})

test('a rotated SVG clip keeps its local offset and applies to the isolated group', async () => {
  const project = scene({ clipPath: 'M5 5H25V55H5Z', rotation: 90, opacity: 0.5 })
  validateProject(project)
  const { draw } = await prepare(project, '.')
  const { canvas } = draw(0)
  assert.ok(Math.abs(alpha(canvas, 48, 22) - 128) <= 1)
  assert.equal(alpha(canvas, 48, 12), 0)
  assert.equal(alpha(canvas, 22, 48), 0)
})

test('inspection detects children hidden by a curved edge or a diagonal cut', async () => {
  const project = scene({
    clipRadius: 26, clipPath: 'M0 0H60L0 60Z',
    children: [
      { type: 'rect', id: 'corner', fill: 'red', width: 4, height: 4 },
      { type: 'rect', id: 'cut', fill: 'red', x: 38, y: 38, width: 4, height: 4 },
      { type: 'rect', id: 'visible', fill: 'red', x: 20, y: 20, width: 4, height: 4 },
    ],
  })
  const { draw } = await prepare(project, '.')
  const { canvas, issues } = draw(1, undefined, true)
  assert.deepEqual(issues.map(issue => [issue.code, issue.id]), [['offscreen', 'corner'], ['offscreen', 'cut']])
  assert.deepEqual([alpha(canvas, 12, 12), alpha(canvas, 50, 50), alpha(canvas, 32, 32)], [0, 0, 255])
})

test('replayed masks match direct painting and do not leak to later siblings', async () => {
  const project = scene({
    clipRadius: 20, clipPath: 'M0 0H60V30C30 15 25 50 0 50Z',
    children: Array.from({ length: 20 }, (_, i) => ({
      type: 'rect', id: 'stripe-' + i, fill: '#832cff', x: 3 * i, width: 3,
    })),
  })
  project.layers.push({ type: 'rect', id: 'cursor', fill: 'red', x: tween(0, 60, 8), width: 4, height: 4 })
  const { draw } = await prepare(project, '.')
  for (const frame of [0, 8, 2, 11]) {
    const actual = Buffer.from(draw(frame).canvas.data())
    assert.ok(actual.equals(draw(frame, undefined, true).canvas.data()))
  }
  assert.equal(alpha(draw(0).canvas, 1, 1), 255)
})

test('invalid or empty masks identify clipPath and never render unmasked content', async () => {
  for (const clipPath of ['oops', 'M10 10L40 40', 'M5 5H55V50Z L2', 'M2 3A2 5 0 2 0 0 4']) {
    const { draw } = await prepare(scene({ clipPath }), '.')
    const { issues, canvas } = draw(0, undefined, true)
    assert.equal(issues[0].path, '/layers/0/clipPath')
    assert.equal(issues[0].code, 'invalid-clip-path')
    assert.equal(alpha(canvas, 30, 30), 0)
    assert.throws(() => draw(0), /SVG path/)
  }
  assert.throws(() => validateProject(scene({ clipPath: '  ' })), /clipPath/)
  assert.throws(() => validateProject(scene({ clipRadius: { keyframes: [[1, 0], [1, 20]] } })), /increase/)
})
