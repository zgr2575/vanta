import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { loadProject, locator, ProjectError, validateProject } from '../src/load.js'

const movie = { width: 80, height: 40, fps: 24, duration: 24 }
const layer = { type: 'rect', id: 'card', fill: 'red' }

async function workspace(t: TestContext) {
  await mkdir(resolve('out'), { recursive: true })
  const dir = await mkdtemp(join(resolve('out'), 'load-performance-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function failure(file: string, source: string) {
  await writeFile(file, source)
  try {
    await loadProject(file)
  } catch (error) {
    assert.ok(error instanceof ProjectError, String(error))
    return error
  }
  assert.fail('Expected the project to be rejected')
}

test('error positions match a full parse of awkward but valid JSON', async t => {
  const file = join(await workspace(t), 'scene.json')
  const tricky = { ...layer, id: 'a "quoted" \\', fill: '}],{[\\"' }
  const nested = { type: 'group', id: 'box', children: [tricky, { ...layer, x: 'bad' }] }
  const cases: [object, string][] = [
    [{ ...movie, layers: [tricky, nested] }, '/layers/1/children/1/x'],
    [{ ...movie, layers: [tricky, { ...layer, y: { keyframes: [[4, 1], [4, 2]] } }] }, '/layers/1/y'],
    [{ ...movie, layers: [layer, { type: 'group', id: 'b', children: [layer] }] }, '/layers/1/children/0/id'],
    [{ ...movie, layers: [tricky, { ...layer, id: 'two', trim: 1 }] }, '/layers/1/trim'],
    // A missing field points at the deepest value that exists.
    [{ ...movie, layers: [tricky, { type: 'text', id: 'two' }] }, '/layers/1/text'],
    [{ ...movie, layers: [], 'a/b': 1 }, '/a/b'],
    [{ ...movie, layers: [], 7: 1 }, '/7'],
    [{ width: 80 }, '/height'],
  ]
  for (const [data, path] of cases) {
    for (const indent of [0, 2, '\t']) {
      const source = JSON.stringify(data, null, indent)
      const { path: actual, line, column } = await failure(file, source)
      assert.equal(actual, path)
      assert.deepEqual({ line, column }, locator(source)(path), `${path} with indent ${JSON.stringify(indent)}`)
    }
  }
})

test('escaped property names and Windows line endings keep their position', async t => {
  const file = join(await workspace(t), 'scene.json')
  const source = '\uFEFF{\r\n  "height": 40, "fps": 24, "duration": 2, "layers": [ ],\r\n  "wi\\u0064th" : -1\r\n}'
  const { path, line, column } = await failure(file, source)
  assert.deepEqual({ path, line, column }, { path: '/width', line: 3, column: 18 })
})

test('the first syntax error is reported', async t => {
  const file = join(await workspace(t), 'scene.json')
  const { message, line, column } = await failure(file, '{\n  "width": ,\n  "height": ,\n  // no\n}')
  assert.deepEqual({ message, line, column }, { message: 'ValueExpected', line: 2, column: 12 })
  assert.equal((await failure(file, '')).message, 'ValueExpected')
})

test('every layer in a large project is still checked', () => {
  const layers = Array.from({ length: 2000 }, (_, i) => ({ ...layer, id: 'layer-' + i }))
  const last = (props: object) => () => validateProject({ ...movie, layers: [...layers, { ...layer, id: 'last', ...props }] })
  assert.doesNotThrow(last({}))
  assert.throws(last({ id: 'layer-0' }), { path: '/layers/2000/id', message: 'Duplicate layer id "layer-0"' })
  assert.throws(last({ src: 'a.png' }), { path: '/layers/2000/src', message: 'rect layers do not support src' })
  assert.throws(last({ x: { keyframes: [[0, 1], [3, 1], [2, 1]] } }), { path: '/layers/2000/x' })
  assert.throws(last({ opacity: 'half' }), { path: '/layers/2000/opacity' })
})

test('valid JSON and plain JavaScript load without the diagnostic parser or compiler', async t => {
  const dir = await workspace(t)
  const source = JSON.stringify({ ...movie, layers: [layer] })
  await writeFile(join(dir, 'scene.json'), source)
  await writeFile(join(dir, 'parts.mjs'), 'export default ' + source)
  await writeFile(join(dir, 'scene.mjs'), `export { default } from './parts.mjs'`)
  const script = `
    import { createRequire } from 'node:module'
    const { loadProject } = await import(${JSON.stringify(new URL('../src/load.js', import.meta.url).href)})
    for (const file of process.argv.slice(1)) await loadProject(file)
    const loaded = [...Object.keys(createRequire(import.meta.url).cache), ...process.report.getReport().sharedObjects]
    console.log(JSON.stringify(loaded.filter(name => /jsonc-parser|oxc|transform\\..*node$/.test(name))))
  `
  const output = execFileSync(process.execPath,
    ['--input-type=module', '-e', script, join(dir, 'scene.json'), join(dir, 'scene.mjs')], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(output), [])
})

test('JavaScript scenes can still import typed components, and reload them', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'scene.mjs')
  await writeFile(file, `
    import { card } from './card.js'
    export default { width: 80, height: 40, fps: 24, duration: 24, layers: [card] }
  `)
  for (const fill of ['red', 'blue']) {
    await writeFile(join(dir, 'card.tsx'), `export const card = <rect id="card" fill={'${fill}' as string} />`)
    assert.deepEqual((await loadProject(file)).layers, [{ ...layer, fill }])
  }
})
