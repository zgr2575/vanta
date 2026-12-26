import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { startPreview } from '../src/preview.js'
import { check, sheet, still } from '../src/review.js'
import type { Project } from '../src/types.js'

function footage(path: string, input: string) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', input + ':size=384x216:rate=30',
    '-frames:v', '30', '-c:v', 'libx264', '-g', '10', '-threads', '2', path])
}

async function fixture(t: TestContext, layoutOnly = false) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-playback-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 25 }))
  const file = join(dir, 'project.json')
  const clip = join(dir, 'motion.mp4')
  if (layoutOnly) await writeFile(clip, 'layout must not start a decoder')
  else footage(clip, 'testsrc2=duration=1')
  const project: Project = {
    width: 384, height: 216, fps: 30, duration: 30,
    layers: [{ id: 'camera', type: 'video', src: 'motion.mp4' }],
  }
  await writeFile(file, JSON.stringify(project))
  return { project, file, clip, dir }
}

test('strips and sampled sheets match individual still pixels, including nested clip cuts', async t => {
  const { dir, project } = await fixture(t)
  project.layers = [{
    type: 'group', id: 'scene', start: 3, duration: 19, children: project.layers,
  }]
  const crop = createCanvas(384, 216).getContext('2d')
  for (const [start, frames] of [
    [undefined, [0, 7, 15, 22, 29]], [2, [2, 3, 4, 5]], [27, [27, 28, 29]],
  ] as const) {
    const board = await loadImage(await sheet(project, dir, frames.length, start))
    const cols = Math.ceil(Math.sqrt(frames.length))
    for (const [i, frame] of frames.entries()) {
      crop.drawImage(board, 8 + i % cols * 392, 8 + Math.floor(i / cols) * 248, 384, 216, 0, 0, 384, 216)
      const expected = await loadImage(await still(project, dir, frame))
      const actual = Buffer.from(crop.canvas.data())
      crop.drawImage(expected, 0, 0)
      assert.ok(actual.equals(crop.canvas.data()), 'Unexpected pixels at ' + frame)
    }
  }
  await assert.rejects(sheet(project, dir, 1, 30), /strip start/)
})

test('layout checks retain animation warnings over undecoded footage', async t => {
  const { file, project } = await fixture(t, true)
  project.layers.push({ id: 'badge', type: 'rect', width: 20, fill: 'white',
    x: { keyframes: [[0, 0], [7, 384]], ease: 'step' } })
  const report = await check(project, file)
  assert.equal(report.framesChecked, 30)
  assert.deepEqual(report.issues.map(i => [i.id, i.frame, i.code]), [['badge', 7, 'offscreen']])
})

test('dependency edits reload TS imports, images and missing fonts without touching the entry', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta preview deps-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const scene = join(dir, 'scene.ts')
  const copy = join(dir, 'copy.ts')
  const image = join(dir, 'icon.png')
  async function icon(color: string) {
    const ctx = createCanvas(12, 12).getContext('2d')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 12, 12)
    await writeFile(image, await ctx.canvas.encode('png'))
  }
  await icon('red')
  await writeFile(copy, 'export const fps = 24')
  const source = "import { fps } from './copy.js'; export default { width:32,height:32,duration:20,fps," +
    "layers:[{type:'image',id:'icon',src:'icon.png'}] }"
  await writeFile(scene, source)
  const server = await startPreview(scene, 0)
  t.after(() => server[Symbol.asyncDispose]())
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'http://127.0.0.1:' + addr.port
  const info = async () => (await fetch(url + '/project')).json()
  const frame = async () => Buffer.from(await (await fetch(url + '/frame/0')).arrayBuffer())
  assert.equal((await info()).fps, 24)
  const before = await frame()
  await rm(copy)
  assert.equal((await fetch(url + '/project')).status, 422)
  await writeFile(copy, 'export const fps = ')
  assert.match((await info()).error, /copy\.ts/)
  await writeFile(copy, 'export const fps = 30')
  const changed = await info()
  assert.equal(changed.fps, 30)
  assert.ok(before.equals(await frame()))
  await icon('blue')
  assert.notEqual((await info()).revision, changed.revision)
  assert.equal((await fetch(url + '/frame/0?rev=' + changed.revision)).status, 409)
  assert.ok(!before.equals(await frame()))
  await writeFile(scene, source.replace('layers:', "fonts:[{family:'Demo',src:'demo.ttf'}],layers:"))
  const missing = await info()
  assert.equal((await fetch(url + '/frame/0')).status, 422)
  await writeFile(join(dir, 'demo.ttf'), 'invalid font')
  assert.notEqual((await info()).revision, missing.revision)
})

test('preview reuses a video stream through playback and invalidates it after edits', async t => {
  const { dir, project, file, clip } = await fixture(t)
  const server = await startPreview(file, 0)
  t.after(() => server[Symbol.asyncDispose]())
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'http://127.0.0.1:' + addr.port
  async function request(frame: number) {
    const response = await fetch(url + '/frame/' + frame)
    assert.equal(response.status, 200)
    return Buffer.from(await response.arrayBuffer())
  }
  const original = await request(0)
  for (const n of [1, 4, 17, 2, 3, 0]) {
    const response = await request(n)
    const png = await still(project, dir, n)
    const ctx = createCanvas(384, 216).getContext('2d')
    ctx.drawImage(await loadImage(response), 0, 0)
    const data = Buffer.from(ctx.canvas.data())
    ctx.drawImage(await loadImage(png), 0, 0)
    assert.ok(data.equals(ctx.canvas.data()))
  }
  assert.match((await (await fetch(url + '/inspect/0')).json()).image, /^data:image\/png;base64,/)

  // Once idle, the server should release FFmpeg and its source file handle.
  await new Promise(resolve => setTimeout(resolve, 1250))
  const replacement = join(dir, 'red.mp4')
  footage(replacement, 'color=c=red')
  await rename(replacement, clip)
  const red = await request(0)
  assert.ok(!original.equals(red))
  const inspection = await (await fetch(url + '/inspect/0')).json()
  assert.equal(inspection.image, 'data:image/png;base64,' + red.toString('base64'))
  await writeFile(file, JSON.stringify({ ...project, layers: [], background: '#acf' }))
  assert.ok(!red.equals(await request(0)))
})
