import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { activeClips, audioMix, videoFrames, videoStream } from '../src/media.js'
import { renderRange } from '../src/export.js'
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

test('independent readers keep source order, share matching clocks and release early', async t => {
  const dir = await footage(t)
  const tiles = Array.from({ length: 10 }, (_, i) => ({ ...clip, id: 'tile' + i, trim: i / 24 }))
  const scene = { ...project, layers: [...tiles, { ...tiles[2], id: 'copy' }] }
  const stream = videoStream(scene, dir, 0, 7)
  try {
    for (let frame = 0; frame < 3; frame++) {
      const item = await stream.next()
      assert.equal(item.done, false)
      const images = item.value!
      // Repeated placements belong to their original decoder's channel.
      assert.deepEqual([...images.keys()], tiles.flatMap(l => l.id === 'tile2' ? [l.id, 'copy'] : [l.id]))
      assert.equal(images.get('copy'), images.get('tile2'))
      for (const [i, tile] of tiles.entries()) {
        const image = images.get(tile.id)!
        assert.ok('getContext' in image)
        assert.equal(image.getContext('2d').getImageData(0, 0, 1, 1).data[0], (frame * 2 + i) * 10)
      }
    }
  } finally {
    await stream.return(undefined)
  }
})

test('a failed parallel read leaves the previous movie intact', async t => {
  const dir = await footage(t)
  const movie = join(dir, 'previous.mp4')
  await writeFile(movie, 'previous')
  const scene = { ...project, layers: [clip, { ...clip, id: 'bad', start: 2, src: 'broken.mov' }] }
  await assert.rejects(renderRange(scene, dir, movie), /broken\.mov|No such file/i)
  assert.equal(await readFile(movie, 'utf8'), 'previous')
})

test('concurrent trims share a WebM probe and a failed probe can be retried', async t => {
  const dir = await footage(t)
  const src = 'same.webm'
  const scene = { ...project, layers: [
    { ...clip, src }, { ...clip, src, id: 'second', trim: 0.25 },
  ] }
  execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, clip.src),
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-threads', '1', '-speed', '8', join(dir, src)])
  // Both spawn and execFile pass through the same Node launch point. Count
  // real processes without replacing the decoder or the ffprobe response.
  const spawner = ChildProcess.prototype as ChildProcess & { spawn(options: { file: string }): void }
  const spy = t.mock.method(spawner, 'spawn')
  const probes = () => spy.mock.calls.filter(call => call.arguments[0].file === 'ffprobe').length
  assert.equal((await videoFrames(scene, dir, 0)).size, 2)
  assert.equal(probes(), 1)
  assert.equal((await videoFrames(scene, dir, 1)).size, 2)
  assert.equal(probes(), 1)
  await writeFile(join(dir, src), 'invalid header')
  const broken = { ...project, layers: [{ ...clip, src }] }
  await assert.rejects(videoFrames(broken, dir, 0), /ffprobe/)
  await assert.rejects(videoFrames(broken, dir, 0), /ffprobe/)
  assert.equal(probes(), 3)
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
