import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { renderSegments } from '../src/segments.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "vanta ' & "))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { dir, cache: join(dir, '.vanta'), output: join(dir, '-out.mp4') }
}

function ffmpeg(...args: string[]) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { windowsHide: true })
}

test('reject invalid chunk sizes and ambiguous or out-of-range parts before writing', async t => {
  const { dir, cache, output } = await workspace(t)
  const project: Project = { width: 32, height: 32, fps: 30, duration: 10, layers: [] }
  for (const part of ['', '0/2', '1/0', '3/2', '1.5/2', '1/2x', '1/9007199254740992']) {
    await assert.rejects(renderSegments(project, dir, output, { cache, part }), /--part/)
  }
  for (const chunk of [0, -1, 0.5, Infinity]) {
    await assert.rejects(renderSegments(project, dir, output, { cache, chunk }), /--chunk/)
  }
  await assert.rejects(renderSegments(project, dir, output, { cache, part: '1/2', join: true }), /--join/)
  assert.deepEqual(await readdir(dir), [])
})

test('only chunks containing a changed nested layer or asset are invalidated', async t => {
  const { dir, cache, output } = await workspace(t)
  const image = (fill: string) => writeFile(join(dir, 'photo.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${fill}"/></svg>`)
  await image('#00f')
  const intro = { type: 'rect' as const, id: 'intro', fill: 'red', duration: 5 }
  const project: Project = {
    width: 32, height: 32, fps: 3, duration: 13,
    layers: [{
      type: 'group', id: 'outer', start: 1, duration: 11,
      children: [intro, {
        type: 'group', id: 'inner', start: 2, children: [
          { type: 'image', id: 'photo', src: 'photo.svg', start: 3 },
          { type: 'image', id: 'clipped', src: 'missing.png', start: 9 },
        ],
      }],
    }],
  }
  const render = () => renderSegments(project, dir, output, { cache })
  assert.deepEqual(await render(), { hits: 0, rendered: 3, total: 3 })
  intro.fill = 'blue'
  assert.deepEqual(await render(), { hits: 2, rendered: 1, total: 3 })
  await image('#f00')
  await assert.rejects(renderSegments(project, dir, output, { cache, join: true }), /chunk 2/)
  assert.deepEqual(await render(), { hits: 2, rendered: 1, total: 3 })
  assert.deepEqual(await renderSegments(project, dir, output, {
    cache, mute: true, workers: 2, chunk: 6, crf: 18, preset: 'veryfast',
  }), { hits: 3, rendered: 0, total: 3 })
  await assert.rejects(renderSegments(project, dir, output, { cache, join: true, crf: 30 }), /chunk 1/)
  await assert.rejects(renderSegments(project, dir, output, { cache, join: true, preset: 'slow' }), /chunk 1/)
})

test('a relocated video can join with a new volume without re-encoding frames', async t => {
  const { dir, cache, output } = await workspace(t)
  const clip = { type: 'video' as const, id: 'clip', src: 'source.mp4', volume: 0 }
  const project: Project = { width: 32, height: 32, fps: 10, duration: 6, layers: [clip] }
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=32x32:r=10:d=1',
    '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libx264', '-c:a', 'aac', join(dir, clip.src))
  const options = { cache, chunk: 3 }
  await renderSegments(project, dir, '', { ...options, part: '1/1' })
  await cp(join(dir, clip.src), join(dir, 'copy.mp4'))
  clip.src = 'copy.mp4'
  clip.volume = 0.5
  assert.deepEqual(await renderSegments(project, dir, output, { ...options, join: true }),
    { hits: 2, rendered: 0, total: 2 })
  const audio = ffmpeg('-i', output, '-map', '0:a:0', '-f', 's16le', 'pipe:1')
  assert.ok(audio.some(byte => byte !== 0))
})

test('merge offline parts in frame order, check transfers, and mix audio once at the end', async t => {
  const { dir, cache, output } = await workspace(t)
  const options = { cache, chunk: 4 }
  const project: Project = {
    width: 32, height: 32, fps: 30, duration: 13,
    layers: ['#f00', '#0f0', '#00f', '#fff'].map((fill, i) => ({
      type: 'rect', id: String(i), fill, start: 4 * i, duration: 4,
    })),
    audio: [{ src: 'tone.wav', start: 4 }],
  }
  await writeFile(output, 'original')
  const assemble = () => renderSegments(project, dir, output, { ...options, join: true })
  assert.deepEqual(await renderSegments(project, dir, output, { ...options, part: '1/3' }),
    { hits: 0, rendered: 2, total: 2 })
  await assert.rejects(assemble(), /chunk 2/)
  for (const i of [2, 3]) {
    const other = join(dir, 'worker-' + i)
    assert.deepEqual(await renderSegments(project, dir, output, { ...options, cache: other, part: i + '/3' }),
      { hits: 0, rendered: 1, total: 1 })
    await cp(other, cache, { recursive: true })
  }
  const names = (await readdir(cache)).sort()
  assert.equal(names.length, 4)
  await assert.rejects(assemble(), /tone\.wav/)
  assert.equal(await readFile(output, 'utf8'), 'original')
  assert.deepEqual((await readdir(cache)).sort(), names)
  ffmpeg('-f', 'lavfi', '-i', 'sine=sample_rate=48000:duration=1', join(dir, 'tone.wav'))
  project.audio![0].volume = 0.5
  assert.deepEqual(await assemble(), { hits: 4, rendered: 0, total: 4 })
  const frames = ffmpeg('-i', output, '-vf', 'scale=1:1', '-fps_mode', 'passthrough',
    '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1')
  assert.equal(frames.length, 13 * 3)
  for (let i = 0; i < 13; i++) {
    const rgb = [...frames.subarray(i * 3, i * 3 + 3)].map(channel => channel > 128)
    assert.deepEqual(rgb, [0, 1, 2].map(channel => i === 12 || Math.floor(i / 4) === channel))
  }
  // The last chunk is a single frame. Its decode timestamp must follow the
  // preceding B-frames at the same interval as the rest of the stream.
  const packets = ffmpeg('-i', output, '-map', '0:v:0', '-c:v', 'copy', '-f', 'framecrc', 'pipe:1')
    .toString().split('\n').filter(line => line.startsWith('0,'))
  const dts = packets.map(line => Number(line.split(',')[1]))
  assert.equal(dts.length, 13)
  for (let i = 1; i < dts.length; i++) assert.equal(dts[i] - dts[i - 1], dts[1] - dts[0])
  const audio = ffmpeg('-i', output, '-map', '0:a:0', '-ac', '1', '-f', 's16le', 'pipe:1')
  assert.ok(audio.subarray(0, 9600).every(byte => byte === 0))
  assert.ok(audio.subarray(14400, 40000).some(byte => byte !== 0))
  assert.ok(Math.abs(audio.length / 2 - 13 * 48000 / 30) < 1024)

  await writeFile(join(cache, names[0]), 'truncated transfer')
  await assert.rejects(assemble(), /corrupt/)
  assert.deepEqual(await renderSegments(project, dir, output, options), { hits: 3, rendered: 1, total: 4 })
  assert.deepEqual((await readdir(cache)).sort(), names)
})
