import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { loadProject } from '@zgr2575/vanta'

async function workspace(t: TestContext) {
  // Keep fixtures in the package scope so generated JSX can resolve the
  // public runtime exactly as it does in the shipped examples.
  const root = resolve('out')
  await mkdir(root, { recursive: true })
  const dir = await mkdtemp(join(root, 'import scene-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('the package loads its JSON, TypeScript and TSX examples', async () => {
  const title = 'examples/title.json'
  assert.deepEqual(await loadProject(title), JSON.parse(await readFile(title, 'utf8')))
  const swell = await loadProject('examples/swell.ts')
  assert.ok(swell.layers.some(layer => layer.id === 'wave-0' && layer.type === 'rect'))
  const orbit = await loadProject('examples/orbit.tsx')
  const dial = orbit.layers.find(layer => layer.id === 'dial')
  assert.ok(dial?.type === 'group')
  assert.ok(dial.children.some(layer => layer.id === 'moon' && layer.type === 'ellipse'))
})

test('NodeNext imports reload edited dependencies of a nested JSX component', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'movie.tsx')
  await mkdir(join(dir, 'parts'))
  await writeFile(file, `
    import { Title } from './parts/Title.js'
    export default <movie width={160} height={90} fps={24} duration={12}>
      <Title name="Morning" />
    </movie>
  `)
  await writeFile(join(dir, 'parts', 'Title.tsx'), `
    import { ink } from '../palette.js'
    export function Title({ name }: { name: string }) {
      return <text id="heading" color={ink}>{name}</text>
    }
  `)
  for (const color of ['#112233', '#445566']) {
    await writeFile(join(dir, 'palette.ts'), `export const ink: string = '${color}'`)
    const scene = await loadProject(file)
    assert.deepEqual(scene.layers, [{ type: 'text', id: 'heading', text: 'Morning', color }])
  }
})

test('syntax errors identify the broken component and a corrected save recovers', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'scene.tsx')
  const component = join(dir, 'Card.tsx')
  await writeFile(file, `
    import Card from './Card'
    export default <movie width={80} height={40} fps={24} duration={2}><Card /></movie>
  `)
  await writeFile(component, 'const color: string = "red"\nexport default () => <rect fill={color}>\n')
  await assert.rejects(loadProject(file), { name: 'SyntaxError', message: /Card\.tsx:2:\d+/ })
  await writeFile(component, 'export default () => <rect id="card" fill="red" />')
  assert.deepEqual((await loadProject(file)).layers, [{ type: 'rect', id: 'card', fill: 'red' }])
})

test('plain ESM projects can import the public authoring API', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'movie.mjs')
  await writeFile(file, `
    import { defineProject, tween } from '@zgr2575/vanta'
    export default defineProject({
      width: 80, height: 40, duration: 24, fps: 24,
      layers: [{ type: 'rect', id: 'bar', fill: 'red', x: tween(0, 10, 23, 'linear') }],
    })
  `)
  const project = await loadProject(file)
  assert.deepEqual(project.layers[0].x, { keyframes: [[0, 0], [23, 10]], ease: 'linear' })
})

test('JSON syntax errors preserve line and column after a byte order mark', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'movie.json')
  await writeFile(file, '\uFEFF{\n  "width": 12,\n  "height": ,\n  "layers": []\n}')
  await assert.rejects(loadProject(file), { path: '', line: 3, column: 13 })
})
