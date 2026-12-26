import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { activeClips, audioMix, videoFrames, videoStream } from '../src/media.js'
import type { Picture, Project } from '../src/types.js'

const clip: Picture = { id: 'take', type: 'video', src: 'source.mov' }
const project: Project = { width: 320, height: 180, duration: 20, fps: 12, layers: [clip] }

async function footage(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-decode-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  // Twenty-four unique frames at twice the project rate. Keep both halves
  // uniform so alpha and timing assertions are independent of resampling.
  const input = Buffer.alloc(24 * 320 * 180 * 4)
  for (let i = 0; i < input.length; i += 4) {
    const frame = Math.floor(i / (320 * 180 * 4))
    const left = (i / 4) % 320 < 160
    input[i] = frame * 10
    input[i + 3] = left ? 255 : 128
  }
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s:v', '320x180', '-framerate', '24',
    '-i', 'pipe:0', '-c:v', 'qtrle', '-pix_fmt', 'argb', join(dir, clip.src),
  ], { input })
  return dir
}

test('display decoding respects nested animated transforms, fit and source limits', async t => {
  const dir = await footage(t)
  const scene: Project = {
    ...project,
    layers: [{
      type: 'group', id: 'card', width: 80, height: 60, scale: { keyframes: [[0, 0.5], [9, 1.5]] },
      children: [
        { ...clip, id: 'source' },
        { ...clip, id: 'contain', fit: 'contain', decodeSize: 'display' },
        { ...clip, id: 'cover', fit: 'cover', decodeSize: 'display' },
        { ...clip, id: 'stretch', fit: 'stretch', decodeSize: 'display' },
        { ...clip, id: 'full', scale: 5, decodeSize: 'display' },
      ],
    }],
  }
  const frames = await videoFrames(scene, dir, 0)
  const size = (id: string) => [frames.get(id)!.width, frames.get(id)!.height]
  assert.deepEqual(size('source'), [320, 180])
  assert.deepEqual(size('contain'), [120, 68])
  assert.deepEqual(size('cover'), [160, 90])
  assert.deepEqual(size('stretch'), [120, 90])
  assert.deepEqual(size('full'), [320, 180])
  const scaled = frames.get('cover')
  assert.ok(scaled && 'getContext' in scaled)
  assert.ok(Math.abs(scaled.getContext('2d').getImageData(145, 4, 1, 1).data[3] - 128) <= 1)
})

test('sparse sheets agree with the full clip, nested trim, held tail and standalone stills', async t => {
  const dir = await footage(t)
  const scene: Project = {
    ...project, layers: [{
      type: 'group', id: 'slide', start: 1, duration: 16,
      children: [{ ...clip, start: 1, trim: 0.125, width: 80, height: 45, decodeSize: 'display' }],
    }],
  }
  function pixels(frames: Awaited<ReturnType<typeof videoFrames>>) {
    const frame = frames.get('take')
    if (!frame) return
    assert.ok('getContext' in frame)
    return Buffer.from(frame.data())
  }
  const all = []
  for await (const frame of videoStream(scene, dir, 0, 20)) all.push(pixels(frame))
  assert.equal(all[2]![0], 30)
  assert.equal(all[11]![0], 210)
  assert.equal(all[16]![0], 230)
  const selected = [0, 3, 5, 9, 11, 16, 18]
  let i = 0
  for await (const frame of videoStream(scene, dir, 0, 20, selected)) {
    assert.deepEqual(pixels(frame), all[selected[i++]])
  }
  assert.equal(i, selected.length)
  for (const at of [5, 16]) assert.deepEqual(pixels(await videoFrames(scene, dir, at)), all[at])
  for (const bad of [[0, 0], [9, 1], [0, 20], [2.5]]) {
    await assert.rejects(videoStream(scene, dir, 0, 20, bad).next(), /increasing/)
  }
})

test('identical clocks share a canvas, trims do not, and skipped clips never open', async t => {
  const dir = await footage(t)
  const scene: Project = {
    ...project, layers: [
      clip, { ...clip, id: 'crop', x: 120, fit: 'contain' }, { ...clip, id: 'late', trim: 0.25 },
      { ...clip, id: 'missing', src: 'unseen.mov', start: 3, duration: 2 },
    ],
  }
  for await (const frames of videoStream(scene, dir, 0, 9, [0, 2, 8])) {
    assert.ok(frames.has('take'))
    assert.equal(frames.get('take'), frames.get('crop'))
    assert.notEqual(frames.get('take'), frames.get('late'))
    assert.ok(!frames.has('missing'))
  }
})

test('invisible parents skip picture decoding without muting the track', async () => {
  const scene: Project = { ...project, layers: [{
    type: 'group', id: 'hidden', opacity: 0,
    children: [{ ...clip, volume: 0.75 }],
  }] }
  assert.equal(activeClips(scene, 0, 20).length, 0)
  assert.equal((await videoFrames(scene, '.', 1)).size, 0)
  assert.ok(audioMix(scene, '.', 0, 20).inputs.some(file => file.endsWith(clip.src)))
  const parent = scene.layers[0]
  parent.opacity = { ease: 'step', keyframes: [[0, 0], [8, 1], [10, 0]] }
  assert.equal(activeClips(scene, 0, 20, [0, 9, 18]).length, 1)
  for await (const images of videoStream(scene, '.', 0, 20, [1, 4, 11, 17])) {
    assert.equal(images.size, 0)
  }
})
