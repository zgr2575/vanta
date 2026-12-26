import assert from 'node:assert/strict'
import { link, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { batch } from '../src/batch.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta batch-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'variants.json')
  const output = join(dir, 'movies')
  const cache = join(dir, 'cache')
  const project: Project = {
    width: 64, height: 32, duration: 12, fps: 3,
    layers: [{
      id: 'scene', type: 'group', start: 5, duration: 6,
      children: [{ type: 'rect', id: 'stripe', start: 1, duration: 2, fill: 'red' }],
    }],
  }
  return { dir, file, output, cache, project }
}

test('dry runs preserve the template and report clipped, disjoint time ranges', async t => {
  const { dir, project, file, output, cache } = await workspace(t)
  const original = structuredClone(project)
  await writeFile(file, JSON.stringify([
    { name: 'moved', overrides: { stripe: { start: 5, fill: 'red' } } },
    { name: 'longer', overrides: { stripe: { duration: 9 } } },
    { name: 'unchanged', overrides: { stripe: { fill: 'red' } } },
  ]))
  const { variants } = await batch(project, dir, file, output, { dryRun: true, cache })
  assert.deepEqual(variants[0].layers, [{
    id: 'stripe', fields: ['start'], before: { start: 6, end: 8 }, after: { start: 10, end: 11 },
  }])
  assert.deepEqual(variants.map(v => v.intervals), [
    [{ start: 6, end: 8 }, { start: 10, end: 11 }], [{ start: 8, end: 11 }], [],
  ])
  assert.deepEqual(project, original)
  assert.deepEqual(await readdir(dir), ['variants.json'])
})

test('an invalid later row prevents all writes, including cache population', async t => {
  const { dir, project, file, output, cache } = await workspace(t)
  const first = { name: 'safe', overrides: {} }
  const invalid = [
    ...['../escape', 'bad/name', 'CON', 'SAFE', 'Lpt2', 'A:stream'].map(name => ({ ...first, name })),
    { name: 'unknown', overrides: { nope: {} } },
    ...[{ id: 'x' }, { type: 'text' }, { children: [] }, { text: 'x' }, { fill: 4 },
      { fill: '#bogus' }, { x: { keyframes: [[2, 1], [1, 2]] } }, { constructor: {} },
      JSON.parse('{"__proto__":{"unsafe":true}}')].map(stripe => ({ name: 'bad', overrides: { stripe } })),
  ]
  for (const row of invalid) {
    await writeFile(file, JSON.stringify([first, row]))
    await assert.rejects(batch(project, dir, file, output, { cache }), /name|Duplicate|unknown|override|bad|Reserved/)
  }
  assert.equal(Object.hasOwn(Object.prototype, 'unsafe'), false)
  assert.deepEqual(await readdir(dir), ['variants.json'])
})

test('protect media referenced by later variants, including hard links', async t => {
  const { dir, project, file } = await workspace(t)
  project.layers.push({ id: 'clip', type: 'video', src: 'original.mp4' })
  await writeFile(join(dir, 'original.mp4'), 'original')
  await writeFile(join(dir, 'second.mp4'), 'second')
  await link(join(dir, 'second.mp4'), join(dir, 'first.mp4'))
  await writeFile(file, JSON.stringify([
    { name: 'first', overrides: {} },
    { name: 'other', overrides: { clip: { src: 'second.mp4' } } },
  ]))
  await assert.rejects(batch(project, dir, file, dir), /overwrite/)
  assert.equal(await readFile(join(dir, 'first.mp4'), 'utf8'), 'second')
})

test('sequential exports share unchanged chunks across variants', async t => {
  const { dir, project, file, output, cache } = await workspace(t)
  await writeFile(file, JSON.stringify([
    { name: 'blue', overrides: { stripe: { fill: 'blue' } } },
    { name: 'green', overrides: { stripe: { fill: 'green' } } },
  ]))
  const { variants } = await batch(project, dir, file, output, { cache })
  assert.deepEqual(variants.map(v => v.segments), [
    { hits: 0, rendered: 2, total: 2, reused: false }, { hits: 1, rendered: 1, total: 2, reused: false },
  ])
  assert.notDeepEqual(await readFile(variants[0].output), await readFile(variants[1].output))
  await batch(project, dir, file, output)
  assert.deepEqual((await readdir(output)).sort(), ['blue.mp4', 'green.mp4'])
})
