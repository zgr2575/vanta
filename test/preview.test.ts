import assert from 'node:assert/strict'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Script } from 'node:vm'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { startPreview } from '../src/preview.js'

const scene = {
  width: 32, height: 16, fps: 24, duration: 3,
  layers: [{ id: 'dot', type: 'rect', width: 4, fill: 'red', x: { keyframes: [[0, 0], [2, 32]] } }],
}

async function preview(t: TestContext, name = 'scene.json', source = JSON.stringify(scene)) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, name)
  await writeFile(file, source)
  const server = await startPreview(file, 0)
  t.after(() => server[Symbol.asyncDispose]())
  const address = server.address()
  assert.ok(address && typeof address === 'object' && address.port > 0)
  assert.equal(address.address, '127.0.0.1')
  return { file, url: 'http://127.0.0.1:' + address.port }
}

test('preview serves the rendered pixels and matching animated layer inspection', async t => {
  const { url } = await preview(t)
  const info = await (await fetch(url + '/project')).json()
  assert.deepEqual(info, { name: 'scene.json', revision: 1, width: 32, height: 16, fps: 24, duration: 3 })
  const [frame, other, inspection] = await Promise.all([
    fetch(url + '/frame/1?rev=1'), fetch(url + '/frame/0'), fetch(url + '/inspect/1'),
  ])
  assert.equal(frame.headers.get('content-type'), 'image/png')
  const png = Buffer.from(await frame.arrayBuffer())
  const ctx = createCanvas(32, 16).getContext('2d')
  ctx.drawImage(await loadImage(png), 0, 0)
  assert.deepEqual([...ctx.getImageData(16, 4, 1, 1).data], [255, 0, 0, 255])
  assert.notDeepEqual(png, Buffer.from(await other.arrayBuffer()))
  const { bounds, issues, image } = await inspection.json()
  assert.deepEqual(bounds, [{ id: 'dot', type: 'rect', x: 16, y: 0, width: 4, height: 16, opacity: 1 }])
  assert.deepEqual(issues, [])
  assert.equal(image, 'data:image/png;base64,' + png.toString('base64'))
  const last = await (await fetch(url + '/inspect/2')).json()
  assert.equal(last.issues[0].code, 'offscreen')
})

test('preview recovers after an invalid save and an atomic replacement', async t => {
  const { file, url } = await preview(t)
  const { revision } = await (await fetch(url + '/project')).json()
  await writeFile(file, '{')
  const broken = await fetch(url + '/project')
  assert.equal(broken.status, 422)
  assert.match((await broken.json()).error, /scene\.json:1:\d+/)
  await writeFile(file + '.new', JSON.stringify({ ...scene, duration: 1 }))
  await rename(file + '.new', file)
  const updated = await (await fetch(url + '/project')).json()
  assert.notEqual(updated.revision, revision)
  assert.equal(updated.duration, 1)
  assert.equal((await fetch(url + '/frame/0?rev=' + revision)).status, 409)
  assert.equal((await fetch(url + '/frame/0?rev=' + updated.revision)).status, 200)
  assert.equal((await fetch(url + '/frame/1')).status, 400)
})

test('preview reloads the TypeScript entry point', async t => {
  const code = (fps: number) => 'const fps: number = ' + fps + '; export default { ...' + JSON.stringify(scene) + ', fps }'
  const { file, url } = await preview(t, 'scene.ts', code(8))
  assert.equal((await (await fetch(url + '/project')).json()).fps, 8)
  await writeFile(file, code(30))
  assert.equal((await (await fetch(url + '/project')).json()).fps, 30)
})

test('a failed frame leaves inspection available to diagnose a missing asset', async t => {
  const layers = [{ id: 'asset', type: 'image', src: 'missing.png' }]
  const { url } = await preview(t, 'broken.json', JSON.stringify({ ...scene, layers }))
  assert.equal((await fetch(url + '/frame/0')).status, 422)
  const { issues } = await (await fetch(url + '/inspect/0')).json()
  assert.equal(issues[0].code, 'image-load')
  assert.equal(issues[0].id, 'asset')
})

test('preview exposes only the local page and read-only, bounded frame routes', async t => {
  const { url } = await preview(t)
  const page = await fetch(url)
  assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.match(await page.text(), /src="\/preview.js"/)
  new Script(await (await fetch(url + '/preview.js')).text())
  for (const path of ['/scene.json', '/frame/-1', '/frame/1.5', '/inspect/0?file=other.json']) {
    assert.equal((await fetch(url + path)).status, 404)
  }
  assert.equal((await fetch(url + '/project', { method: 'POST' })).status, 405)
  assert.equal((await fetch(url + '/project', { headers: { origin: 'https://example.org' } })).status, 403)
  const status = await new Promise((resolve, reject) => {
    get(url, { headers: { host: 'example.org' } }, res => {
      res.resume()
      resolve(res.statusCode)
    }).on('error', reject)
  })
  assert.equal(status, 403)
})
