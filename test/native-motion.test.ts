import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { prepare } from '../src/draw.js'
import { walk } from '../src/load.js'
import { motionSampler, nativeMotionAvailable } from '../src/native-motion.js'
import { animate, sample, tween } from '../src/time.js'
import type { Ease, Layer, Project } from '../src/types.js'

const skip = !nativeMotionAvailable() && 'Build the optional addon with npm run build:motion'

function enable(t: TestContext, value: string) {
  const old = process.env.VANTA_NATIVE_MOTION
  t.after(() => {
    if (old === undefined) delete process.env.VANTA_NATIVE_MOTION
    else process.env.VANTA_NATIVE_MOTION = old
  })
  process.env.VANTA_NATIVE_MOTION = value
}

function fixture(): Project {
  const ease: Ease[] = ['in', 'out', 'inOut', 'step', 'linear']
  const shared = tween(-13, 17, 21)
  const children: Layer[] = Array.from({ length: 132 }, (_, i) => ({
    type: 'rect', id: 'bar-' + i, start: i % 7, fill: '#89abefcc',
    x: { keyframes: [[1, i], [8, i * 1.3], [11, 20.17], [33, 90.1]], ease: ease[i % 5] },
    y: shared, width: tween(1.25, 2.75, 17, ease[i % 5], i % 3),
    height: animate(48, f => i * Math.sin(f / 23) + 4),
  }))
  return { width: 128, height: 64, duration: 64, fps: 24, layers: [
    { type: 'group', id: 'box', start: 2, clipRadius: tween(4, 12, 21), children: [
      { type: 'group', id: 'chart', start: 3, opacity: tween(1, 0.4, 33), children },
    ] },
    { type: 'rect', id: 'front', fill: '#123', x: shared, y: 1, width: 5, height: 4 },
  ] }
}

test('motion is opt-in and missing builds or small batches stay on TypeScript', t => {
  enable(t, '0')
  const scene = fixture()
  assert.equal(motionSampler(scene), undefined)
  process.env.VANTA_NATIVE_MOTION = '1'
  if (!nativeMotionAvailable()) assert.equal(motionSampler(scene), undefined)
  assert.equal(motionSampler({ ...scene, layers: scene.layers.slice(1) }), undefined)
  const tweens: Layer[] = Array.from({ length: 512 }, (_, i) => ({
    type: 'rect', id: String(i), fill: '#111', x: tween(i, 0, 42, i % 2 ? 'in' : 'linear'),
  }))
  assert.equal(motionSampler({ ...scene, layers: tweens }), undefined)
})

test('motion skips excessive tables, noninteger keys and mostly inactive batches', { skip }, t => {
  enable(t, '1')
  const scene = fixture()
  scene.layers[0].x = tween(0, 100, 2 ** 30)
  assert.equal(motionSampler(scene), undefined)
  scene.layers[0].x = tween(0, 100, 5.5)
  assert.equal(motionSampler(scene), undefined)
  scene.layers[0].x = 0
  scene.layers[0].duration = 12
  assert.equal(motionSampler(scene), undefined)
})

test('exact scalar parity across nested offsets, shared clocks, holds, curves and seeks', { skip }, t => {
  enable(t, '1')
  const scene = fixture()
  const motion = motionSampler(scene)
  assert.ok(motion)
  const unknown = tween(1, 12, 10)
  assert.equal(motion.sample(undefined, 0, 9), 9)
  assert.equal(motion.sample(7, 0), 7)
  assert.equal(motion.sample(unknown, 3), sample(unknown, 3))
  for (const f of [...Array.from({ length: 64 }, (_, i) => i), 30, 7, 7, 2, 8, 14, 20, 26, 25, 55, 18]) {
    motion.beginFrame(f)
    for (const { layer, start } of walk(scene.layers)) {
      for (const value of Object.values(layer)) {
        if (!Array.isArray(value?.keyframes)) continue
        const local = f - start
        assert.equal(motion.sample(value, local), sample(value, local), layer.id + ' at ' + f)
      }
    }
  }
})

test('draw and inspection match the TypeScript renderer through repeated seeks', { skip }, async t => {
  enable(t, '0')
  const scene = fixture()
  const reference = await prepare(scene, '.')
  process.env.VANTA_NATIVE_MOTION = '1'
  const actual = await prepare(scene, '.')
  for (const f of [0, 7, 18, 32, 55, 22, 18]) {
    for (const inspect of [false, true]) {
      const a = reference.draw(f, undefined, inspect)
      const b = actual.draw(f, undefined, inspect)
      assert.deepEqual(b.bounds, a.bounds)
      assert.deepEqual(b.issues, a.issues)
      assert.ok(a.canvas.data().equals(b.canvas.data()), 'Frame ' + f)
    }
  }
})
