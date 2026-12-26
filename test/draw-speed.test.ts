import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare } from '../src/draw.js'
import { tween } from '../src/time.js'
import type { Layer, Project } from '../src/types.js'

function project(layers: Layer[]): Project {
  return { width: 240, height: 120, fps: 30, duration: 90, layers }
}

function labels(): Layer[] {
  return Array.from({ length: 12 }, (_, i) => ({
    id: 'label-' + i, type: 'text', x: 36 * (i % 5), y: Math.floor(i / 5) * 26,
    fontSize: 18, color: '#edf6d3ce', text: 'A' + i,
  }))
}

test('direct chart fills preserve fractional coordinates, local time and empty boxes', async () => {
  const chart = project(Array.from({ length: 40 }, (_, i) => ({
    id: 'bar-' + i, type: 'rect', x: i * 5.9, width: 4.25, start: i, duration: 25,
    y: tween(40, 6, 18), height: tween(-1, 108, 18), fill: '#ff522888',
  })))
  const { draw } = await prepare(chart, '.')
  for (const frame of [0, 1, 9, 34, 60, 89, 45]) {
    const actual = Buffer.from(draw(frame).canvas.data())
    assert.ok(actual.equals(draw(frame, undefined, true).canvas.data()))
  }
})

// Inspection walks every original layer so its output is also a reference
// for the display-list renderer. Seek both forward and backward across cuts.
test('static labels replay in order over moving backgrounds across seeks and transforms', async () => {
  for (const transform of [{ x: 12 }, { x: 12.4, rotation: 17, scale: 1.1 }, { scale: tween(0.4, 1.5, 40) }]) {
    const scene = project([
      { id: 'back', type: 'rect', fill: '#195ab6', width: tween(30, 240, 60) },
      { id: 'card', type: 'group', ...transform, width: 194, height: 82, clip: true, start: 4, duration: 66,
        children: [
          ...labels(),
          { type: 'ellipse', id: 'sun', x: tween(-10, 120, 50), y: 30, width: 22, height: 22, fill: 'red' },
        ] },
    ])
    const { draw } = await prepare(scene, '.')
    for (const f of [0, 3, 4, 33, 69, 70, 75, 5, 48]) {
      const actual = Buffer.from(draw(f).canvas.data())
      const { canvas, bounds } = draw(f, undefined, true)
      assert.ok(actual.equals(canvas.data()), 'Pixel mismatch at frame ' + f)
      assert.equal(bounds.length, f >= 4 && f < 70 ? 15 : 1)
    }
  }
})

test('nested timed layers and dynamic scalars never freeze in a recording', async () => {
  const lines: Layer[] = Array.from({ length: 40 }, (_, i) => ({
    type: 'rect', id: 'line-' + i, start: i * 2, duration: 3,
    width: 6, height: 30, x: i * 6, y: tween(0, 50, 2), fill: '#ffeedd',
  }))
  const scene = project([{ type: 'group', id: 'block', start: 3, children: [...labels(), ...lines] }])
  const { draw } = await prepare(scene, '.')
  for (const frame of [4, 73, 5, 9, 82, 83, 84, 13, 3]) {
    const actual = Buffer.from(draw(frame).canvas.data())
    const { canvas, bounds } = draw(frame, undefined, true)
    assert.ok(actual.equals(canvas.data()), 'Pixel mismatch at frame ' + frame)
    const ids = bounds.filter(b => b.type === 'rect').map(b => b.id)
    assert.deepEqual(ids, lines.filter(l => l.start! + 3 <= frame && frame < l.start! + 6).map(l => l.id))
  }
})

test('isolated static layers composite as a group on a transparent surface', async () => {
  const scene = project([
    { type: 'group', id: 'fade', opacity: 0.6, shadow: { x: 3, y: 4, color: '#12123b' }, children: labels() },
    { type: 'rect', id: 'cover', x: tween(0, 240, 40), width: 80, fill: '#fa130d' },
  ])
  scene.background = 'transparent'
  const { draw } = await prepare(scene, '.')
  for (const frame of [0, 27, 50, 89, 1]) {
    const actual = Buffer.from(draw(frame).canvas.data())
    assert.ok(actual.equals(draw(frame, undefined, true).canvas.data()))
  }
})
