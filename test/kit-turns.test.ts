import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare } from '../src/draw.js'
import { validateProject } from '../src/load.js'
import type { Group, Layer, Project } from '../src/types.js'
import * as kit from '../src/kit/turns.js'

const size = { width: 320, height: 180 }
const at = 5
// Hot background: any uncovered pixel is unmistakable magenta.
const from: Layer[] = [{ id: 'old', type: 'rect', fill: '#103050', width: 320, height: 180 },
  { id: 'old-mark', type: 'ellipse', fill: '#e0e8f0', x: 31.5, y: 40, width: 60, height: 60 }]
const to: Layer[] = [{ id: 'new', type: 'rect', fill: '#e8e0c8', width: 320, height: 180 },
  { id: 'new-mark', type: 'ellipse', fill: '#205040', x: 200.5, y: 70, width: 60, height: 60 }]
const box = { x: 40, y: 50, width: 70, height: 36, radius: 8 }
const o = { size, from, to, at }
const a = { ...box, fill: '#d05030' }
const b = { x: 200, y: 120, width: 80, height: 24, radius: 12, fill: '#30a060' }

const cases: Record<string, () => Group> = {
  portal: () => kit.portalTurn('t', { ...o, focus: { x: 60, y: 60 }, rim: { color: '#ffffff' } }),
  ellipse: () => kit.portalTurn('t', { ...o, shape: 'ellipse', radius: 10 }),
  lens: () => kit.portalTurn('t', { ...o, shape: 'lens' }),
  hexagon: () => kit.portalTurn('t', { ...o, shape: 'hexagon', focus: { x: 0, y: 180 } }),
  diamond: () => kit.portalTurn('t', { ...o, shape: 'diamond' }),
  window: () => kit.windowTurn('t', { ...o, box, face: { id: 'face', type: 'rect', fill: '#d05030' } }),
  dive: () => kit.diveTurn('t', { ...o, box }),
  diveHexagon: () => kit.diveTurn('t', { ...o, box: { x: 230, y: 10, width: 60, height: 60 }, shape: 'hexagon' }),
  match: () => kit.matchTurn('t', { ...o, a, b }),
  collapse: () => kit.collapseTurn('t', { ...o, a, b }),
  split: () => kit.splitTurn('t', { ...o, focus: { x: 120, y: 90 } }),
  splitAlong: () => kit.splitTurn('t', { ...o, travel: 'along', angle: -30, stagger: 3 }),
  shove: () => kit.shoveTurn('t', o),
  mask: () => kit.maskTurn('t', { ...o, colors: ['#d05030', '#30a060'] }),
  maskDiagonal: () => kit.maskTurn('t', { ...o, angle: 215, parallax: 1, push: 1 }),
  block: () => kit.blockTurn('t', { ...o, colors: ['#d05030', '#30a060'] }),
  burst: () => kit.blockTurn('t', { ...o, colors: ['#d05030'], origin: { x: 60, y: 60 }, tile: 'diamond' }),
  whip: () => kit.whipTurn('t', { ...o, direction: 'down' }),
  velocity: () => kit.velocityTurn('t', { ...o, ground: '#103050' }),
  frame: () => kit.frameTurn('t', { ...o, rim: { color: '#ffffff' } }),
}
const project = (layers: Layer[]): Project => ({ ...size, fps: 30, duration: 60, background: '#ff00ff', layers })

function* walk(layers: Layer[]): Generator<Layer> {
  for (const layer of layers) {
    yield layer
    if (layer.type === 'group') yield* walk(layer.children)
  }
}
async function film(layers: Layer[]) {
  const data = project(layers)
  validateProject(data)
  const { draw } = await prepare(data, '.')
  return (frame: number) => {
    const { canvas } = draw(frame)
    return Buffer.from(canvas.getContext('2d').getImageData(0, 0, size.width, size.height).data)
  }
}
/** Pixels in which the magenta background shows. */
function bare(pixels: Buffer) {
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] > pixels[i + 1] + 60 && pixels[i + 2] > pixels[i + 1] + 60) count++
  }
  return count
}

for (const [name, make] of Object.entries(cases)) {
  test(`${name}: covered throughout, exact at rest on both sides`, async () => {
    const group = make()
    const frame = await film([group])
    // The scenes without a drawn shape or face; those are part of the picture.
    const extra = (key: 'a' | 'b'): Layer[] => name === 'match' || name === 'collapse'
      ? [{ id: 'shape', type: 'rect', ...(key === 'a' ? a : b) }] : []
    const old = (await film([...from, ...extra('a')]))(0)
    const next = (await film([...to, ...extra('b')]))(0)
    for (const f of [0, at - 1]) assert.ok(frame(f).equals(old), `frame ${f} is not the old scene`)
    let changed = 0
    let previous = old
    let landed = -1
    for (let f = at; f < 60; f++) {
      const pixels = frame(f)
      assert.equal(bare(pixels), 0, `frame ${f} shows the background`)
      if (!pixels.equals(previous)) changed++
      if (landed < 0 && pixels.equals(next)) landed = f
      if (landed >= 0) assert.ok(pixels.equals(next), `frame ${f} moved after landing`)
      previous = pixels
    }
    assert.ok(landed > at, 'never lands')
    assert.ok(changed > 8, `only ${changed} distinct frames`)
  })
}

test('scenes are instanced once, except for real planes', () => {
  for (const [name, make] of Object.entries(cases)) {
    const layers = [...walk([make()])]
    const copies = layers.filter(layer => layer.type === 'rect' && layer.fill === '#103050' && layer.id.startsWith('old'))
    assert.equal(copies.length, name === 'shove' ? 4 : name.startsWith('split') ? 2 : 1, name)
    assert.equal(layers.filter(layer => layer.id.startsWith('new-mark')).length, 1, name)
    assert.ok(JSON.stringify(make()).length < 60_000, name)
    assert.deepEqual(make(), make(), name)
  }
})

test('landing follows frames and the group can be shortened', async () => {
  const frame = await film([kit.portalTurn('t', { ...o, frames: 9, duration: 30 })])
  const next = (await film(to))(0)
  assert.ok(!frame(at + 8).equals(next))
  assert.ok(frame(at + 9).equals(next))
  assert.ok(bare(frame(30)) > 0)
})

test('invalid input is refused', () => {
  assert.throws(() => kit.portalTurn('t', { ...o, frames: 1 }), RangeError)
  assert.throws(() => kit.portalTurn('t', { ...o, at: -1 }), RangeError)
  assert.throws(() => kit.portalTurn('t', { ...o, focus: { x: 999, y: 0 } }), RangeError)
  assert.throws(() => kit.diveTurn('t', { ...o, box: { ...box, width: 0 } }), RangeError)
  assert.throws(() => kit.shoveTurn('t', { ...o, bands: 9 }), RangeError)
  assert.throws(() => kit.shoveTurn('t', { ...o, cuts: [20, 10] }), RangeError)
  assert.throws(() => kit.splitTurn('t', { ...o, stagger: 40 }), RangeError)
  assert.throws(() => kit.blockTurn('t', { ...o, colors: [] }), RangeError)
  assert.throws(() => kit.velocityTurn('t', { ...o, ground: '#000', build: 12 }), RangeError)
})
