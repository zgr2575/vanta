import assert from 'node:assert/strict'
import test from 'node:test'
import type { Canvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import { cubeMark, deviceTurn, dial, documentDeck, gemOrbit, packageUnfold, tileTransition } from '../src/kit/objects.js'
import { validateProject } from '../src/load.js'
import type { Group, Layer, Mesh, Project } from '../src/types.js'

const box = { width: 320, height: 240, frames: 60 }
const objects: Record<string, () => Group> = {
  device: () => deviceTurn({ ...box, id: 'device', device: { width: 100, height: 190 }, colors: { body: '#334', screen: '#eef' },
    blocks: [{ x: 8, y: 10, width: 60, height: 20, fill: '#f60', radius: 5 }, { x: 8, y: 40, width: 70, height: 50, fill: '#06f' }] }),
  tiles: () => tileTransition({ ...box, id: 'tiles', colors: ['#f60', '#06f'], from: 'center' }),
  mark: () => cubeMark({ ...box, id: 'mark', pattern: ['##.o', '#..o', 'oo##'], colors: { '#': '#f60', o: '#06f' }, gap: 0.08 }),
  gem: () => gemOrbit({ ...box, id: 'gem', colors: { gem: '#6cf', shards: ['#fff', '#fc6'] } }),
  burst: () => gemOrbit({ ...box, id: 'burst', motion: 'burst', seed: 9, colors: { gem: '#6cf', shards: ['#fff'] } }),
  deck: () => documentDeck({ ...box, frames: 80, id: 'deck', present: 45, page: { width: 90, height: 120, radius: 4 },
    pages: Array.from({ length: 5 }, () => ({ fill: '#fff', marks: [{ x: 10, y: 10, width: 50, height: 8, fill: '#333' }] })) }),
  carton: () => packageUnfold({ ...box, id: 'carton', carton: { width: 90, height: 60, depth: 70 },
    colors: { outside: '#c96', inside: '#fda', product: '#6cf' } }),
  dial: () => dial({ ...box, id: 'dial', value: 0.7, colors: { base: '#223', knob: '#ccd', tick: '#556', active: '#f60', pointer: '#f00' } }),
}

const scene = (...layers: Layer[]): Project => ({ width: 320, height: 240, fps: 30, duration: 80, background: '#000', layers })
const pixel = (canvas: Canvas, x: number, y: number) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
const meshes = (layer: Layer): Mesh[] => layer.type === 'group' ? layer.children.flatMap(meshes) : layer.type === 'mesh' ? [layer] : []

async function render(layer: Layer) {
  const project = scene(layer)
  validateProject(project)
  return prepare(project, '.')
}

for (const [name, build] of Object.entries(objects)) {
  test(`${name} is valid, serializable, repeatable and visible`, async () => {
    const layer = build()
    assert.deepEqual(build(), layer)
    assert.deepEqual(JSON.parse(JSON.stringify(layer)), layer)
    const movie = await render(layer)
    for (const frame of [0, 20, 30, 45, 59, 79]) {
      const { data } = movie.draw(frame).canvas.getContext('2d').getImageData(0, 0, 320, 240)
      const lit = data.some((v, i) => i % 4 !== 3 && v > 0)
      const empty = name === 'tiles' && (frame === 0 || frame >= 59)
      assert.equal(lit, !empty, `frame ${frame}`)
    }
  })
}

test('nothing jumps between frames', () => {
  for (const [name, build] of Object.entries(objects)) {
    for (const mesh of meshes(build())) {
      for (const field of ['rotateX', 'rotateY', 'rotation'] as const) {
        const value = mesh[field]
        if (typeof value !== 'object') continue
        value.keyframes.forEach(([frame, v], i, keys) => {
          if (!i || keys[i - 1][0] !== frame - 1) return
          assert.ok(Math.abs(v - keys[i - 1][1]) < 60, `${name} ${mesh.id} ${field} at ${frame}`)
        })
      }
    }
  }
})

test('tiles cover the whole frame at the handoff and then clear it', async () => {
  const color = (id: string, fill: string): Layer => ({ id, type: 'rect', width: 320, height: 240, fill })
  const movie = await render(tileTransition({ ...box, frames: 61, id: 't', colors: ['#f00'], outgoing: [color('a', '#0f0')], incoming: [color('b', '#00f')] }))
  assert.deepEqual(pixel(movie.draw(0).canvas, 5, 5), [0, 255, 0, 255])
  for (const frame of [29, 30]) {
    const { data } = movie.draw(frame).canvas.getContext('2d').getImageData(0, 0, 320, 240)
    for (let i = 0; i < data.length; i += 4) assert.ok(data[i] > 190 && data[i + 1] < 12 && data[i + 2] < 12, `frame ${frame} pixel ${i / 4}: ${data.slice(i, i + 3)}`)
  }
  for (const [x, y] of [[5, 5], [160, 120], [315, 235]]) assert.deepEqual(pixel(movie.draw(60).canvas, x, y), [0, 0, 255, 255])
})

test('a cube mark lands exactly on its cells', async () => {
  const movie = await render(cubeMark({ ...box, id: 'm', pattern: ['#.', '##'], colors: '#fff', cell: 60 }))
  const { canvas } = movie.draw(59)
  for (const [x, y] of [[102, 62], [158, 118], [102, 178], [218, 178]]) assert.ok(pixel(canvas, x, y)[0] > 190)
  for (const [x, y] of [[163, 117], [97, 62], [223, 178]]) assert.equal(pixel(canvas, x, y)[0], 0)
})

test('shards pass in front of and behind the gem', () => {
  const order = (gemOrbit({ ...box, id: 'g', shards: 1, colors: { gem: '#fff', shards: ['#f00'] } }).children as Group[])
    .map(run => run.children.map(layer => layer.id.split('-')[2]).join())
  assert.ok(order.includes('gem,shard0'))
  assert.ok(order.includes('shard0,gem'))
})

test('device content lands on the screen area', async () => {
  const movie = await render(deviceTurn({ ...box, id: 'd', device: { width: 120, height: 200, bezel: 10, radius: 0 },
    colors: { body: '#00f', screen: '#000' }, content: [{ id: 'ui', type: 'rect', width: 100, height: 180, fill: '#0f0' }] }))
  const { canvas } = movie.draw(59)
  assert.deepEqual(pixel(canvas, 112, 32), [0, 255, 0, 255])
  assert.deepEqual(pixel(canvas, 208, 208), [0, 255, 0, 255])
  assert.ok(pixel(canvas, 106, 120)[2] > 150)
})

test('the last pose holds after the baked frames', async () => {
  const movie = await render(objects.dial())
  const bytes = (frame: number) => Buffer.from(movie.draw(frame).canvas.data())
  assert.ok(bytes(59).equals(bytes(79)))
})

test('bad options fail early', () => {
  assert.throws(() => dial({ ...box, id: 'd', value: 2, colors: { base: '#000', knob: '#000', tick: '#000', active: '#000', pointer: '#000' } }), RangeError)
  assert.throws(() => cubeMark({ ...box, id: 'm', pattern: ['x'], colors: { o: '#fff' } }), /no color for "x"/)
  assert.throws(() => tileTransition({ ...box, id: 't', colors: [] }), RangeError)
  assert.throws(() => gemOrbit({ ...box, id: 'g', lens: 0.2, colors: { gem: '#fff', shards: ['#fff'] } }), /too close/)
  assert.throws(() => documentDeck({ ...box, id: 'p', page: { width: 50, height: 50 },
    pages: [{ fill: '#fff', marks: [{ x: 40, y: 0, width: 20, height: 5, fill: '#000' }] }] }), /past its surface/)
})
