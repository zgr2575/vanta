import assert from 'node:assert/strict'
import test from 'node:test'
import { validateProject } from '../src/load.js'
import { cubicBezier, easings, focusCamera, follow, toScreen, tweenWith } from '../src/motion-design.js'
import { prepare } from '../src/draw.js'
import { sample } from '../src/time.js'

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`)
const viewport = { width: 1280, height: 720 }

test('Bézier easing solves time, not the curve parameter', () => {
  const line = cubicBezier(0.2, 0.2, 0.7, 0.7)
  for (const t of [0, 0.1, 0.5, 0.93, 1]) near(line(t), t)
  // At s = 0.5 these handles give x = 0.3125 and y = 0.6875.
  near(cubicBezier(0.1, 0.5, 0.4, 1)(0.3125), 0.6875)
  // The tangent is vertical here, so rounding in x is magnified in y.
  near(cubicBezier(1, 0, 0, 1)(0.5), 0.5, 1e-4)
  assert.ok(easings.accent(0.6) > 1)
  assert.throws(() => cubicBezier(-0.1, 0, 1, 1), RangeError)
  assert.throws(() => cubicBezier(0, NaN, 1, 1), RangeError)
})

test('tweenWith keeps exact endpoints and accepts named eases', () => {
  const value = tweenWith(0.1, 0.7, 7, easings.enter, 5)
  assert.equal(sample(value, 0), 0.1)
  assert.equal(sample(value, 12), 0.7)
  assert.equal(sample(value, 99), 0.7)
  near(sample(tweenWith(0, 8, 4, 'in'), 2), 1)
  assert.equal(tweenWith(3, 3, 50).keyframes.length, 2)
  assert.throws(() => tweenWith(0, 1, 0), RangeError)
})

test('follow settles on schedule without overshoot', () => {
  const value = follow(100, { fps: 60, frames: 180, settle: 0.5, from: 0 })
  near(sample(value, 30), 99, 1e-5)
  let previous = -1
  for (let f = 0; f < 180; f++) {
    const now = sample(value, f)
    assert.ok(now >= previous && now <= 100)
    previous = now
  }
  assert.equal(previous, 100)
  assert.ok(value.keyframes.length < 100, 'settled frames should collapse to a hold')
})

test('follow carries velocity through an early retarget at any frame rate', () => {
  const at = (fps: number) => follow({ keyframes: [[0, 0], [fps / 10, 100], [fps / 5, 0]], ease: 'step' },
    { fps, frames: fps })
  const value = at(1000)
  const speed = (f: number) => sample(value, f + 1) - sample(value, f)
  // The jump in target must not cause a jump in speed.
  assert.ok(speed(199) > 0.1)
  near(speed(199), speed(200), 0.05)
  assert.ok(sample(value, 210) > sample(value, 200), 'momentum continues after the reversal')
  for (const time of [0.1, 0.2, 0.3, 0.7]) near(sample(at(30), time * 30), sample(value, time * 1000), 1e-6)
})

test('follow trails a moving track by a constant distance', () => {
  const value = follow({ keyframes: [[0, 0], [300, 300]] }, { fps: 30, frames: 300, settle: 0.5 })
  near(250 - sample(value, 250), 2 * 30 * 0.5 / 6.638352068, 1e-6)
})

const regions = {
  button: { x: 900, y: 500, width: 200, height: 60 },
  table: { x: 100, y: 150, width: 500, height: 400 },
  corner: { x: 1180, y: 0, width: 100, height: 60 },
}

test('camera centers the region, holds exactly, and returns to the stage', () => {
  const camera = focusCamera({ viewport, regions, moves: [
    { at: 10, frames: 30, to: 'button', maxZoom: 2 }, { at: 60, frames: 30, to: 'stage' },
  ] })
  for (const f of [40, 47, 60]) {
    const center = toScreen(camera, { x: 1000, y: 530 }, f)
    // Centering would show space right of the stage, so x stops at its edge.
    near(center.x, 720)
    near(center.y, 360, 21)
    assert.deepEqual(center, toScreen(camera, { x: 1000, y: 530 }, 40))
  }
  assert.deepEqual([0, 10, 90, 200].map(f => [sample(camera.x, f), sample(camera.y, f), sample(camera.scale, f)]),
    Array(4).fill([0, 0, 1]))
  const free = focusCamera({ viewport, regions, keepInside: false, moves: [{ at: 0, frames: 20, to: 'corner' }] })
  near(toScreen(free, { x: 1230, y: 30 }, 20).x, 640)
  near(toScreen(free, { x: 1230, y: 30 }, 20).y, 360)
})

test('camera paths are straight, monotonic and never reveal the stage edge', () => {
  const camera = focusCamera({ viewport, regions, from: 'table', moves: [{ at: 0, frames: 40, to: 'corner' }] })
  const point = { x: 1230, y: 30 }
  const a = toScreen(camera, point, 0), b = toScreen(camera, point, 40)
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  let last = 0
  for (let f = 0; f <= 40; f++) {
    const p = toScreen(camera, point, f)
    near(((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length, 0)
    const along = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length
    assert.ok(along >= last - 1e-9)
    last = along
    const start = toScreen(camera, { x: 0, y: 0 }, f), end = toScreen(camera, { x: 1280, y: 720 }, f)
    assert.ok(start.x <= 1e-6 && start.y <= 1e-6 && end.x >= 1280 - 1e-6 && end.y >= 720 - 1e-6)
  }
  const linear = focusCamera({ viewport, regions, moves: [{ at: 0, frames: 20, to: 'corner', ease: 'linear' }] })
  near(sample(linear.scale, 10) ** 2, sample(linear.scale, 20))
})

test('camera rejects unclear requests', () => {
  const run = (moves: Parameters<typeof focusCamera<keyof typeof regions>>[0]['moves']) =>
    focusCamera({ viewport, regions, moves })
  // @ts-expect-error Region names are checked while authoring.
  assert.throws(() => run([{ at: 0, frames: 10, to: 'buton' }]), /Unknown camera region/)
  assert.throws(() => run([{ at: 0, frames: 10, to: 'table' }, { at: 9, frames: 10, to: 'stage' }]), /previous/)
  assert.throws(() => run([{ at: 0, frames: 10, to: 'table', padding: 360 }]), /padding/)
  assert.throws(() => focusCamera({ viewport, stage: { width: 1280, height: 3000 },
    regions: { page: { x: 0, y: 0, width: 1280, height: 3000 } }, moves: [{ at: 0, frames: 9, to: 'page' }] }), /cannot fit/)
})

test('toScreen agrees with the renderer', async () => {
  const camera = focusCamera({ viewport: { width: 320, height: 180 }, stage: { width: 640, height: 360 },
    regions: { dot: { x: 400, y: 200, width: 40, height: 40 } }, moves: [{ at: 0, frames: 10, to: 'dot' }] })
  const project = { width: 320, height: 180, fps: 30, duration: 11, layers: [{ id: 'cam', type: 'group' as const, ...camera,
    children: [{ id: 'dot', type: 'rect' as const, fill: 'red', x: 400, y: 200, width: 40, height: 40 }] }] }
  validateProject(project)
  assert.deepEqual(JSON.parse(JSON.stringify(project)), project)
  const { draw } = await prepare(project, '.')
  const dot = draw(6, undefined, true).bounds.find(b => b.id === 'dot')!
  const p = toScreen(camera, { x: 400, y: 200 }, 6)
  near(dot.x, p.x, 1e-3)
  near(dot.y, p.y, 1e-3)
})
