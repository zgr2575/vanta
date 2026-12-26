import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { batch } from '../src/batch.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta batch-speed-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'variants.json')
  const output = join(dir, 'movies')
  const project: Project = {
    width: 32, height: 32, duration: 4, fps: 2,
    layers: [{ id: 'box', type: 'rect', fill: 'red' }],
  }
  const run = async (rows: unknown, options = {}) => {
    await writeFile(file, JSON.stringify(rows))
    return batch(project, dir, file, output, options)
  }
  return { dir, output, project, run }
}

test('equal variants share a render but not a file', async t => {
  const { output, run } = await workspace(t)
  const { variants } = await run([
    { name: 'one', overrides: { box: { fill: 'blue', x: 4 } } },
    { name: 'two', overrides: { box: { x: 4, fill: 'blue' } } },
    { name: 'other', overrides: { box: { fill: 'blue', x: 5 } } },
    { name: 'plain', overrides: {} },
    { name: 'same', overrides: { box: { fill: 'red' } } },
  ])
  const [one, two, other, plain, same] = await Promise.all(variants.map(v => readFile(v.output)))
  assert.deepEqual(two, one)
  assert.deepEqual(same, plain)
  assert.notDeepEqual(other, one)
  assert.notDeepEqual(plain, one)
  const inodes = await Promise.all(variants.map(async v => (await stat(v.output, { bigint: true })).ino))
  assert.equal(new Set(inodes).size, 5)
  await writeFile(variants[0].output, 'edited')
  assert.deepEqual(await readFile(variants[1].output), one)
  assert.equal((await readdir(output)).length, 5)
})

test('cached batches reuse verified movies and repair damaged ones', async t => {
  const { dir, run } = await workspace(t)
  const cache = join(dir, 'cache')
  const rows = [
    { name: 'one', overrides: { box: { fill: 'blue' } } },
    { name: 'two', overrides: { box: { fill: 'blue' } } },
  ]
  const reused = async () => (await run(rows, { cache })).variants.map(v => v.segments?.reused)
  assert.deepEqual(await reused(), [false, true])
  assert.deepEqual(await reused(), [true, true])
  const exports = join(cache, 'exports')
  const [movie] = await readdir(exports)
  await writeFile(join(exports, movie), 'corrupt')
  assert.deepEqual(await reused(), [false, true])
})

test('template problems surface in the first variant that keeps them', async t => {
  const { dir, output, project, run } = await workspace(t)
  await writeFile(join(dir, 'real.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')
  project.layers = [
    { id: 'photo', type: 'image', src: 'placeholder.png' },
    { id: 'frame', type: 'group', children: [{ id: 'box', type: 'rect', fill: 'bogus' }] },
  ]
  const fixed = { photo: { src: 'real.svg' }, box: { fill: 'red' } }
  const plan = (overrides: unknown) => run([{ name: 'ok', overrides: fixed }, { name: 'later', overrides }], { dryRun: true })
  assert.equal((await plan(fixed)).variants.length, 2)
  await assert.rejects(plan({ box: { fill: 'red' } }), /^Error: later: Missing asset: .*placeholder\.png/)
  await assert.rejects(plan({ photo: { src: 'real.svg' } }), /^Error: later: Invalid color "bogus"/)
  // A partial check must still name the position in the complete project.
  await assert.rejects(plan({ ...fixed, box: { fill: 4 } }), /later: \/layers\/1\/children\/0\/fill/)
  await assert.rejects(plan({ ...fixed, frame: { shadow: { color: 'nope' } } }), /later: /)
  await assert.rejects(stat(output), { code: 'ENOENT' })
})

test('moving a group reports new windows for its overridden children', async t => {
  const { project, run } = await workspace(t)
  project.layers = [{ id: 'frame', type: 'group', children: [{ id: 'box', type: 'rect', fill: 'red', duration: 1 }] }]
  const { variants } = await run([
    { name: 'moved', overrides: { frame: { start: 2 }, box: { fill: 'blue' } } },
    { name: 'recolored', overrides: { box: { fill: 'blue' } } },
  ], { dryRun: true })
  assert.deepEqual(variants.map(v => v.layers.find(l => l.id === 'box')?.after), [{ start: 2, end: 3 }, { start: 0, end: 1 }])
})
