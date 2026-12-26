import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import { contact, layeredBuild, pointer, pointerPosition, pressScale, screenshotFocus, scrollViewport,
  selection, windowContent, windowFrame } from '../src/kit/ui.js'
import { validateProject } from '../src/load.js'
import { sample } from '../src/time.js'
import type { Group, Layer, Project } from '../src/types.js'

const fps = 30
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`)
const child = (group: Layer, id: string): Layer => {
  assert.equal(group.type, 'group')
  for (const layer of (group as Group).children) {
    if (layer.id === id) return layer
    if (layer.type === 'group') try { return child(layer, id) } catch {}
  }
  throw new Error(`Missing ${id}`)
}
function project(layers: Layer[], width = 400, height = 300): Project {
  const value: Project = { width, height, fps, duration: 120, background: '#ffffff', layers }
  validateProject(value)
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value)
  return value
}
type Drawing = ReturnType<Awaited<ReturnType<typeof prepare>>['draw']>
const pixel = (d: Drawing, x: number, y: number) => [...d.canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)]

test('pointer arcs, lands without overshoot and clicks with its tip on target', async () => {
  const moves = [{ at: 5, frames: 25, to: { x: 300, y: 150 } }]
  const hand = { id: 'p', fps, from: { x: 50, y: 150 }, moves, clicks: [36], ring: false as const }
  let previous = 0, bend = 0
  for (let f = 0; f < 40; f++) {
    const p = pointerPosition(hand, f)
    assert.ok(p.x >= previous && p.x <= 300)
    previous = p.x
    bend = Math.max(bend, Math.abs(p.y - 150))
  }
  near(bend, 250 * 0.14, 1)
  const layer = pointer(hand)
  const arrow = child(layer, 'p-arrow')
  near(sample(arrow.x, 36) + 44, 300)
  near(sample(arrow.scale, 36), 0.84)
  near(sample(arrow.scale, 60), 1)
  near(sample(arrow.rotation, 36), 0)
  const { draw } = await prepare(project([layer]), '.')
  assert.deepEqual(pixel(draw(36), 250, 100), [255, 255, 255])
  assert.ok(pixel(draw(36), 304, 162)[0] < 40, 'arrow face sits below and right of the tip')
})

test('pointer rejects a click in motion and is gone after its retreat', () => {
  const base = { id: 'p', fps, from: { x: 0, y: 0 }, moves: [{ at: 0, frames: 20, to: { x: 90, y: 40 } }] }
  assert.throws(() => pointer({ ...base, clicks: [21] }), /still moving/)
  assert.throws(() => pointer({ ...base, retreat: { at: 10 } }), /retreats before/)
  assert.throws(() => pointer({ ...base, moves: [...base.moves, { ...base.moves[0], at: 10 }] }), /overlap/)
  const left = pointer({ ...base, clicks: [25], retreat: { at: 40, frames: 12, by: { x: 200, y: 100 } } })
  assert.equal(left.duration, 52)
  assert.equal(sample(child(left, 'p-arrow').opacity, 52), 0)
  near(sample(child(left, 'p-arrow').x, 52) + 44, 290)
})

test('press and contact share the click frame', () => {
  const scale = pressScale([20], fps)
  assert.deepEqual([0, 17, 20, 40].map(f => sample(scale, f)), [1, 1, 0.95, 1])
  for (let f = 0; f < 60; f++) assert.ok(sample(scale, f) <= 1)
  const answer = contact({ id: 'c', fps, at: 20, region: { x: 5, y: 6, width: 90, height: 40 }, depth: 0.05 })
  assert.equal(answer.start, 20)
  for (let f = 0; f < 15; f++) near(sample(answer.scale, f), sample(scale, 20 + f))
})

test('screenshot focus magnifies real pixels, dims the rest and keeps the pointer attached', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-kit-ui-'))
  try {
    const capture = createCanvas(800, 600)
    const ctx = capture.getContext('2d')
    ctx.fillStyle = '#e0e0e0'
    ctx.fillRect(0, 0, 800, 600)
    ctx.fillStyle = '#00c060'
    ctx.fillRect(500, 300, 160, 120)
    await writeFile(join(dir, 'shot.png'), capture.toBuffer('image/png'))
    const layer = screenshotFocus({
      id: 's', fps, src: 'shot.png', stage: { width: 800, height: 600 }, viewport: { x: 0, y: 0, width: 400, height: 300 },
      regions: { total: { x: 500, y: 300, width: 160, height: 120 } }, radius: 0,
      moves: [{ at: 10, frames: 20, to: 'total' }, { at: 80, frames: 20, to: 'stage' }],
      pointer: { from: { x: 300, y: 500 }, moves: [{ at: 12, frames: 22, to: { x: 580, y: 360 } }], clicks: [42] },
    })
    const { draw } = await prepare(project([layer]), dir)
    assert.deepEqual(pixel(draw(0), 20, 20), [224, 224, 224])
    assert.deepEqual(pixel(draw(0), 260, 160), [0, 192, 96])
    const focused = draw(60)
    assert.deepEqual(pixel(focused, 60, 60), [0, 192, 96], 'the region fills the view undimmed')
    const edge = pixel(focused, 5, 5)
    assert.ok(edge[0] > 110 && edge[0] < 150, `surroundings are dimmed: ${edge}`)
    const arrow = child(layer, 's-pointer-arrow')
    near(sample(arrow.x, 42) + 44, 200)
    near(sample(arrow.x, 110) + 44, 290) // same point, half-size view
    assert.deepEqual(pixel(draw(110), 20, 20), [224, 224, 224])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('window content stays inside rounded corners', async () => {
  const size = { width: 300, height: 200, radius: 20 }
  const area = windowContent(size)
  assert.ok(Math.hypot(20 - area.x, 20 - (200 - area.y - area.height)) <= 20)
  const layer = windowFrame({ id: 'w', fps, x: 50, y: 50, ...size, title: 'Review',
    children: [{ id: 'fill', type: 'rect', width: 900, height: 900, fill: '#ff0000' }] })
  const { draw } = await prepare(project([layer]), '.')
  assert.deepEqual(pixel(draw(0), 200, 180), [255, 0, 0])
  // The title is centered in the 44 px bar.
  const ink = Array.from({ length: 44 }, (_, y) => y).filter(y => {
    const row = draw(0).canvas.getContext('2d').getImageData(160, 50 + y, 80, 1).data
    return row.some((v, i) => i % 4 === 0 && v < 180)
  }).filter(y => y > 1 && y < 42)
  near((ink[0] + ink[ink.length - 1]) / 2, 21.5, 2.5)
  assert.notDeepEqual(pixel(draw(0), 51, 248), [255, 0, 0])
  assert.throws(() => windowContent({ width: 300, height: 40 }), RangeError)
})

test('scroll, build and selection hold exact endpoints', async () => {
  const scroll = scrollViewport({ id: 'v', fps, x: 0, y: 0, width: 200, height: 100, contentHeight: 300,
    moves: [{ at: 10, frames: 20, to: 200 }, { at: 40, frames: 10, to: 50 }],
    children: [{ id: 'end', type: 'rect', y: 200, width: 200, height: 100, fill: '#0000ff' }] })
  assert.deepEqual([0, 30, 35, 60].map(f => sample(child(scroll, 'v-content').y, f) + 0), [0, -200, -200, -50])
  assert.deepEqual([0, 20, 90].map(f => sample(child(scroll, 'v-thumb').opacity, f)), [0, 1, 0])
  assert.throws(() => scrollViewport({ id: 'v', fps, x: 0, y: 0, width: 9, height: 100, contentHeight: 300, children: [],
    moves: [{ at: 0, frames: 9, to: 201 }] }), RangeError)

  const pick = selection({ id: 'pick', fps, handles: true, stops: [
    { at: 10, region: { x: 20, y: 120, width: 80, height: 40 } }, { at: 40, region: { x: 220, y: 200, width: 100, height: 50 } }] })
  assert.equal(sample(child(pick, 'pick-edge').width, 0), 1)
  near(sample(child(pick, 'pick-edge').x, 29), 20, 0.1)
  near(sample(child(pick, 'pick-edge').x, 90), 220)
  near(sample(child(pick, 'pick-handle-2').x, 90) + 6, 320)

  const built = layeredBuild([0, 1].map(i => ({ id: 'b' + i, type: 'rect', x: 210 + i * 60, width: 40, height: 40, fill: '#008000' })),
    { id: 'build', fps, at: 6, stagger: 0.1 })
  assert.equal(sample(child(built, 'build-1').opacity, 9), 0)
  assert.ok(sample(child(built, 'build-0').opacity, 9) > 0)
  const { draw } = await prepare(project([scroll, pick, built]), '.')
  assert.deepEqual(pixel(draw(35), 50, 50), [0, 0, 255])
  assert.deepEqual(pixel(draw(60), 280, 20), [0, 128, 0])
  for (let f = 0; f < 120; f += 7) draw(f)
})
