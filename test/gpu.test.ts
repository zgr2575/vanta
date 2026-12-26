import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { prepare } from '../src/draw.js'
import { prepareGpu } from '../src/gpu.js'
import { nativeBinding } from '../src/native.js'
import { animate, tween } from '../src/time.js'
import type { Layer, Project, Shape } from '../src/types.js'

const rect: Shape = { type: 'rect', id: 'bar', fill: '#2c82ff', y: 8, width: 12, height: 11 }
const scene: Project = { width: 97, height: 59, fps: 30, duration: 40, layers: [rect] }
const available = process.platform === 'win32' && nativeBinding('gpu') !== undefined
const skip = !available && 'optional Direct3D 11 addon absent'

const previous = process.env.VANTA_GPU
test.after(() => {
  if (previous === undefined) delete process.env.VANTA_GPU
  else process.env.VANTA_GPU = previous
})

test('GPU rendering requires an explicit opt-in and an installed Windows addon', () => {
  delete process.env.VANTA_GPU
  assert.equal(prepareGpu(scene), undefined)
  process.env.VANTA_GPU = '0'
  assert.equal(prepareGpu(scene), undefined)
  process.env.VANTA_GPU = '1'
  if (!available) assert.equal(prepareGpu(scene), undefined)
})

test('the whole scene falls back for fractional tracks, blending, effects or resources', () => {
  process.env.VANTA_GPU = '1'
  const unsupported: Layer[] = [
    { ...rect, x: 1.5 }, { ...rect, y: tween(12, 17, 6, 'linear') }, { ...rect, x: tween(0, 16, 8) },
    { ...rect, x: tween(0, 12, 1.5, 'linear') }, { ...rect, start: 1.5 },
    { ...rect, height: 16385 }, { ...rect, rotation: 1 }, { ...rect, scale: 2 }, { ...rect, radius: 2 },
    { ...rect, stroke: 'blue' }, { ...rect, shadow: { color: 'red' } }, { ...rect, type: 'ellipse' },
    { ...rect, opacity: 0.8 }, { ...rect, fill: '#1284' }, { ...rect, fill: 'broken-color' },
    { ...rect, fill: { type: 'linear', stops: [[0, 'red'], [1, 'blue']] } },
    { type: 'video', id: 'clip', src: 'clip.mp4' },
    { type: 'group', id: 'group', clipRadius: 2, children: [rect] },
    { type: 'group', id: 'group', clipPath: 'M0 0L10 0L0 10Z', children: [rect] },
    { type: 'group', id: 'group', children: [{ type: 'text', id: 'title', text: 'Hello' }] },
  ]
  for (const layer of unsupported) {
    assert.equal(prepareGpu({ ...scene, layers: [{ ...rect, id: 'eligible' }, layer] }), undefined)
  }
  assert.equal(prepareGpu({ ...scene, background: '#11223366' }), undefined)
  assert.equal(prepareGpu({ ...scene, fonts: [{ family: 'Local', src: 'local.ttf' }] }), undefined)
})

test('hardware pixels match Skia after clipping, local cuts and nonmonotonic seeks',
  { skip }, async t => {
    process.env.VANTA_GPU = '1'
    const bars: Shape[] = Array.from({ length: 70 }, (_, i) => ({
      ...rect, id: 'bar-' + i, x: i - 3, width: 4, y: tween(-4, 22, 13, 'linear'),
      start: i % 4, duration: 14 + i % 8, height: animate(20, f => (i + f) % 24 - 4),
      fill: ['tomato', 'rgb(9, 32, 255)', '#ade', 'transparent'][i % 4],
    }))
    for (const background of [undefined, 'transparent', '#3557f2']) {
      const project: Project = { ...scene, background, layers: [
        { type: 'group', id: 'clip', start: 1, duration: 29, x: -8, y: 5, width: 72, height: 42,
          clip: true, children: [
            { type: 'rect', id: 'paper', fill: '#ccea37', x: tween(2, 18, 7, 'step') },
            { type: 'group', id: 'inner', x: tween(20, -12, 16, 'linear'), y: 8, start: 2, width: 54,
              height: 22, clipRadius: 0, children: bars },
            { type: 'group', id: 'overhang', x: -14, width: 1, children: [{ ...rect, x: 18 }] },
          ] },
        { ...rect, id: 'front', x: 8, y: 17, start: 4, duration: 7, fill: '#f25b37' },
      ] }
      const gpu = prepareGpu(project)
      assert.ok(gpu, 'eligible project must run on hardware')
      t.after(() => gpu.close())
      assert.ok(gpu.adapter.length > 0)
      const cpu = await prepare(project, '.')
      assert.throws(() => gpu.draw(-1), RangeError)
      assert.throws(() => gpu.draw(1.1), RangeError)
      assert.throws(() => gpu.draw(project.duration), RangeError)
      for (const frame of [0, 1, 2, 3, 4, 21, 10, 11, 29, 30, 39, 5, 12, 18, 3]) {
        const bytes = gpu.draw(frame)
        const canvas = cpu.draw(frame).canvas
        assert.ok(bytes.equals(canvas.data()), `RGBA mismatch at frame ${frame}`)
        const straight = canvas.getContext('2d').getImageData(0, 0, project.width, project.height)
        assert.ok(bytes.equals(Buffer.from(straight.data)), `straight alpha mismatch at frame ${frame}`)
      }
      gpu.close()
      assert.throws(() => gpu.draw(0), /open GPU compositor/)
    }
  })

test('a ranged MP4 export reports hardware use and matches the CPU file across holds', { skip }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-gpu-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = join(dir, 'bars.json')
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))
  async function run(name: string, enabled: boolean) {
    const env = { ...process.env, VANTA_NATIVE_MOTION: '0', VANTA_NATIVE_ENCODE: '0',
      VANTA_NATIVE_DECODE: '0', VANTA_GPU: enabled ? '1' : '0' }
    const output = join(dir, name + '.mp4')
    const { stdout } = await promisify(execFile)(process.execPath, [cli, 'render', input,
      '--native', '--from', '3', '--to', '37', '--workers', '1', '-o', output], { env, windowsHide: true })
    const { native, frames } = JSON.parse(stdout)
    assert.equal(frames, 34)
    return { native, bytes: await readFile(output) }
  }
  const project = { ...scene, width: 96, height: 60, layers: [{ ...rect, x: tween(3, 35, 16, 'linear', 7) }] }
  await writeFile(input, JSON.stringify(project))
  const cpu = await run('cpu', false)
  const gpu = await run('gpu', true)
  assert.deepEqual(cpu.native.used, [])
  assert.deepEqual(gpu.native.used, ['gpu'])
  assert.ok(gpu.bytes.equals(cpu.bytes))
  await writeFile(input, JSON.stringify({ ...project, layers: [{ ...rect, x: 0.25 }] }))
  const fallback = await run('fallback', true)
  assert.deepEqual(fallback.native.used, [])
  assert.match(fallback.native.fallback.gpu, /pixel-aligned/)
})
