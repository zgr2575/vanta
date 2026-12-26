import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare } from '../src/draw.js'
import { filaments, type FilamentOptions } from '../src/kit/index.js'
import { validateProject } from '../src/load.js'
import type { Group, Project } from '../src/types.js'

const base: FilamentOptions = { id: 'line', width: 160, height: 80, samples: 2, strands: 1,
  point: u => [u - 0.5, 0], style: { stroke: '#fff', opacity: 1, strokeWidth: 3 } }

async function draw(layer: Group) {
  const scene: Project = { width: 160, height: 80, fps: 30, duration: 12, background: '#000', layers: [layer] }
  const copy: unknown = JSON.parse(JSON.stringify(scene))
  assert.deepEqual(copy, scene)
  validateProject(copy)
  const renderer = await prepare(copy, '.')
  assert.deepEqual(renderer.issues, [])
  return (frame: number) => renderer.draw(frame, undefined, true)
}

test('static strands hold and project depth in units of half the shorter side', async () => {
  const plot = await draw(filaments({ ...base, strands: 2, point: (u, v) => [u - 0.5, v / 4, 2 * v] }))
  const { bounds, canvas } = plot(10)
  const [, flat, close] = bounds
  assert.deepEqual([flat.x, flat.y, flat.width], [60, 40, 40])
  assert.deepEqual([close.x, close.y, close.width], [40, 60, 80])
  const ctx = canvas.getContext('2d')
  assert.equal(ctx.getImageData(50, 40, 1, 1).data[0], 0)
  assert.equal(ctx.getImageData(50, 60, 1, 1).data[0], 255)
})

test('animated curves obey parent offsets, hold no stale paths and support random access', async () => {
  const options: FilamentOptions = { ...base, frames: 4, strands: 8, samples: 16, closed: true,
    point(u, v, t) {
      const angle = 2 * Math.PI * u, r = 0.2 + v / 5 + t / 2
      return [r * Math.cos(angle), r * Math.sin(angle)]
    },
    style: (v, t) => ({ stroke: v < t ? '#dd7544' : '#66bbee', opacity: 1 / 2 }),
  }
  const group = filaments(options)
  assert.deepEqual(group, filaments(options))
  const plot = await draw({ ...group, start: 3 })
  const bytes = (frame: number) => Buffer.from(plot(frame).canvas.data())
  const empty = bytes(2), last = bytes(6)
  assert.equal(plot(4).bounds.length, 9)
  assert.notDeepEqual(bytes(3), empty)
  assert.notDeepEqual(bytes(3), last)
  assert.deepEqual(bytes(7), empty)
  assert.deepEqual(bytes(6), last)
})

test('open strands include the endpoint; closed strands skip it and time excludes the loop seam', async () => {
  const visits: number[][] = []
  const point: FilamentOptions['point'] = (...args) => {
    visits.push(args)
    return [args[0], 0]
  }
  filaments({ ...base, point })
  assert.deepEqual(visits.splice(0), [[0, 0, 0], [1, 0, 0]])
  filaments({ ...base, point, samples: 4, closed: true, frames: 2 })
  assert.deepEqual(visits, [0, 0.5].flatMap(t => [0, 0.25, 0.5, 0.75].map(u => [u, 0, t])))
  const skipped = filaments({ ...base, frames: 1, strands: 2, point: () => [0, 0], style: v => ({ opacity: v }) })
  assert.equal(skipped.children.length, 0)
  await draw(skipped)
})

test('bad geometry and over-budget calls fail during authoring', () => {
  for (const patch of [
    { samples: 1 }, { closed: true }, { strands: 0 }, { width: NaN }, { height: -1 }, { lens: 0 },
    { frames: 1.1 }, { style: { opacity: 2 } }, { style: { strokeWidth: Infinity } },
  ]) assert.throws(() => filaments({ ...base, ...patch }), RangeError)
  for (const z of [NaN, 4, 5, Infinity]) {
    assert.throws(() => filaments({ ...base, point: u => [u, 0, z] }), /frame 0, strand 0, sample 0/)
  }
  for (const patch of [{ frames: 10001 }, { samples: 513, strands: 1000 }]) {
    assert.throws(() => filaments({ ...base, ...patch, point: () => assert.fail('sampled') }), /total samples/)
  }
})
