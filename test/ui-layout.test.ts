import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare } from '../src/draw.js'
import { validateProject } from '../src/load.js'
import { sample } from '../src/time.js'
import { uiLayout } from '../src/kit/ui.js'
import { focusCamera, toScreen } from '../src/motion-design.js'
import type { Project } from '../src/types.js'

const initial = {
  button: { x: 40, y: 12, width: 80, height: 32 },
  details: { x: 40, y: 60, width: 120, height: 0 },
}

test('pins follow independent moves, adjacent changes and sparse holds on any seek', () => {
  const before = structuredClone(initial)
  const ui = uiLayout(initial, [
    { at: 4, frames: 10, to: { button: { width: 140, x: 20 }, details: { height: 54 } } },
    { at: 14, frames: 8, to: { button: { width: 170, y: 20 } } },
    { at: 50_000, frames: 6, to: { button: { x: 55 } } },
  ])
  const pin = ui.pin('button', { u: 1, v: 0.5, dx: -12, dy: -5 })
  assert.deepEqual(initial, before)
  assert.deepEqual(ui.at('button', 0), initial.button)
  assert.deepEqual(ui.at('button', 14), { ...initial.button, width: 140, x: 20 })
  assert.deepEqual(ui.at('button', 49_999), { x: 20, y: 20, width: 170, height: 32 })
  assert.equal(ui.at('button', 50_006).x, 55)
  assert.equal(ui.boxes.details.width, 120)
  assert.ok(typeof pin.x !== 'number' && pin.x.keyframes.length < 32)
  for (const f of [8, 0, 14, 50_001, 16.5, 22, 12.2, 50_100, 30_000]) {
    const r = ui.at('button', f)
    assert.ok(Math.abs(sample(pin.x, f) - (r.x + r.width - 12)) < 1e-8)
    assert.ok(Math.abs(sample(pin.y, f) - (r.y + r.height / 2 - 5)) < 1e-8)
  }
})

test('JSON retains the geometry of an animated control and an icon under a moving camera', async () => {
  const layout = uiLayout(initial, [
    { at: 4, frames: 10, to: { button: { x: 15, width: 104 } } },
  ])
  const camera = focusCamera({
    viewport: { width: 240, height: 140 }, regions: { action: layout.at('button', 14) },
    moves: [{ at: 2, frames: 12, to: 'action' }],
  })
  const project: Project = { width: 240, height: 140, duration: 20, fps: 30, layers: [
    { type: 'group', id: 'camera', ...camera, children: [
      { type: 'rect', id: 'control', ...layout.boxes.button, fill: '#2354aa' },
      { type: 'ellipse', id: 'icon', ...layout.pin('button', { dx: -4, dy: -4 }), width: 8, height: 8, fill: '#fff' },
    ] },
  ] }
  const frozen = JSON.parse(JSON.stringify(project))
  validateProject(frozen)
  const { draw } = await prepare(frozen, '.')
  for (const frame of [14, 4, 0, 7, 19]) {
    const { bounds } = draw(frame, undefined, true)
    const [,control,icon] = bounds
    const r = layout.at('button', frame)
    const p = toScreen(camera, { x: r.x + r.width / 2, y: r.y + r.height / 2 }, frame)
    assert.ok(Math.abs(control.x + control.width / 2 - p.x) < .001)
    assert.ok(Math.abs(icon.x + icon.width / 2 - p.x) < .001)
    assert.ok(Math.abs(icon.y + icon.height / 2 - p.y) < .001)
  }
})

test('reject invalid poses and overlapping changes on the same control', () => {
  const move = { at: 5, frames: 6, to: { button: { x: 10 } } }
  assert.throws(() => uiLayout(initial, [move, move]), /Overlapping/)
  assert.throws(() => uiLayout(initial, [{ ...move, frames: 0 }]), /frames/)
  assert.throws(() => uiLayout(initial, [{ ...move, to: { button: { width: -1 } } }]), /width/)
  assert.throws(() => uiLayout(initial, [{ ...move, to: { button: { y: NaN } } }]), /button.y/)
  assert.throws(() => uiLayout(initial, []).pin('button', { u: Infinity }), /pin/)
  // @ts-expect-error Names come from the original layout.
  assert.throws(() => uiLayout(initial, [{ ...move, to: { missing: { x: 1 } } }]), /Unknown UI region/)
})
