import assert from 'node:assert/strict'
import test from 'node:test'
import * as fx from '../src/kit/effects.js'
import { prepare } from '../src/draw.js'
import { validateProject, walk } from '../src/load.js'
import type { Group, Layer, Project } from '../src/types.js'

const mark = 'M60 0L120 120H0Z'
const size = { width: 320, height: 180 }
const builders: Record<string, () => Group> = {
  lightSweep: () => fx.lightSweep('a', { ...size, radius: 20, frames: 20 }),
  halftoneBurst: () => fx.halftoneBurst('a', { x: 160, y: 90, from: 10, to: 80 }),
  halftoneField: () => fx.halftoneField('a', { ...size, frames: 40 }),
  reededGlow: () => fx.reededGlow('a', { ...size, frames: 40 }),
  arcField: () => fx.arcField('a', { ...size, frames: 40 }),
  horizonGrid: () => fx.horizonGrid('a', { ...size, frames: 40 }),
  calibrationGrid: () => fx.calibrationGrid('a', size),
  travellingBeam: () => fx.travellingBeam('a', { route: { x: 40, y: 30, width: 240, height: 120, radius: 20 }, frames: 40 }),
  rayBurst: () => fx.rayBurst('a', { x: 160, y: 90, inner: 10, outer: 90 }),
  horizonGlow: () => fx.horizonGlow('a', size),
  liftedSurface: () => fx.liftedSurface('a', { x: 60, y: 40, width: 200, height: 90, frames: 12 }),
  planeStack: () => fx.planeStack('a', { x: 60, y: 10, width: 200, height: 160, planes: ['#335', '#557', '#99b'], gap: 30 }),
  markReveal: () => fx.markReveal('a', { width: 120, height: 120, d: mark, fill: '#fff' }),
}
const project = (...layers: Layer[]): Project => ({ ...size, fps: 30, duration: 40, background: '#223', layers })

async function pixels(layers: Layer[], frame: number) {
  const { draw } = await prepare(project(...layers), '.')
  return draw(frame).canvas.getContext('2d').getImageData(0, 0, size.width, size.height).data
}
const at = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * size.width + x) * 4, (y * size.width + x) * 4 + 3)]

for (const [name, build] of Object.entries(builders)) test(`${name} is valid, repeatable and visible`, async () => {
  const layer = build()
  assert.deepEqual(layer, build())
  assert.deepEqual(JSON.parse(JSON.stringify(layer)), layer)
  const value: unknown = project(layer)
  validateProject(value)
  const ids = [...walk([layer])].map(item => item.layer.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every(id => id === 'a' || id.startsWith('a-')))
  const empty = await pixels([], 0)
  assert.notDeepEqual(await pixels([layer], 11), empty)
})

test('lightSweep stays inside the rounded box and clears', async () => {
  const sweep = fx.lightSweep('a', { ...size, radius: 60, frames: 20, band: 3, strength: 1, ease: t => t })
  const middle = await pixels([sweep], 10)
  assert.ok(at(middle, 160, 90)[0] > 150)
  assert.deepEqual(at(middle, 2, 2), [34, 34, 51])
  assert.deepEqual(await pixels([sweep], 25), await pixels([], 0))
})

test('bursts clear and halftoneField leaves its quiet area empty', async () => {
  const empty = await pixels([], 0)
  assert.deepEqual(await pixels([fx.rayBurst('a', { x: 160, y: 90, outer: 90, inner: 9, frames: 20 })], 20), empty)
  const quiet = { x: 100, y: 50, width: 120, height: 80 }
  const field = await pixels([fx.halftoneField('a', { ...size, frames: 40, pitch: 10, fade: 'none', quiet })], 5)
  for (let y = 56; y < 124; y++) for (let x = 106; x < 214; x++) assert.deepEqual(at(field, x, y), [34, 34, 51])
})

test('markReveal finishes as the exact plain mark', async () => {
  const layer = fx.markReveal('a', { width: 120, height: 120, d: mark, fill: '#fff', frames: 30 })
  const got = await pixels([layer], 35)
  const want = await pixels([{ id: 'b', type: 'path', d: mark, fill: '#fff' }], 35)
  assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= 24))
  assert.deepEqual(at(got, 60, 80), [255, 255, 255])
})

test('invalid options fail while authoring', () => {
  assert.throws(() => fx.lightSweep('a', { ...size, frames: 0 }), RangeError)
  assert.throws(() => fx.lightSweep('a', { ...size, angle: 90 }), RangeError)
  assert.throws(() => fx.travellingBeam('a', { route: [{ x: 1, y: 1 }], frames: 9 }), RangeError)
  assert.throws(() => fx.reededGlow('a', { ...size, frames: 9, rim: 'red' }), /#rrggbb/)
  assert.throws(() => fx.planeStack('a', { x: 0, y: 0, ...size, planes: [] }), RangeError)
  assert.throws(() => fx.halftoneField('a', { ...size, frames: 9, pitch: 0.1 }), RangeError)
})
