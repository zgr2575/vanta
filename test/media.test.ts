import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { muxAudio, renderRange } from '../src/export.js'
import { videoFrames } from '../src/media.js'
import { frameRuns } from '../src/timeline.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta media-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function grayFrames(file: string, project: Project) {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-i', file, '-map', '0:v:0', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1',
  ])
  const size = project.width * project.height
  return Array.from({ length: bytes.length / size }, (_, frame) => bytes[frame * size])
}

function audioLevels(file: string) {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1',
  ])
  // Mean amplitude of a 40 ms window, away from the AAC packet boundaries.
  return (seconds: number) => {
    let sum = 0
    const first = Math.round(seconds * 48000)
    for (let i = first; i < first + 1920; i++) sum += Math.abs(bytes.readFloatLE(i * 4))
    return sum / 1920
  }
}

test('hold static frames until a nested layer or keyframe changes', async t => {
  const dir = await workspace(t)
  const project: Project = {
    width: 64, height: 32, fps: 12, duration: 16,
    layers: [{
      type: 'group', id: 'window', start: 2, duration: 10,
      children: [{
        type: 'rect', id: 'step', start: 1, fill: '#fff',
        opacity: { ease: 'step', keyframes: [[0, 0.25], [4, 0.75], [8, 1]] },
      }],
    }],
  }
  assert.deepEqual([...frameRuns(project, 3, 15)], [
    { frame: 3, repeat: 4 }, { frame: 7, repeat: 4 },
    { frame: 11, repeat: 1 }, { frame: 12, repeat: 3 },
  ])
  assert.deepEqual([...frameRuns({ ...project, layers: [] }, 0, 16)], [{ frame: 0, repeat: 16 }])
  for (const workers of [1, 2]) {
    const file = join(dir, `step-${workers}.mp4`)
    await renderRange(project, dir, file, { workers, start: 3, end: 15 })
    const levels = grayFrames(file, project).map(x => Math.round(4 * x / 255))
    assert.deepEqual(levels, [1, 1, 1, 1, 3, 3, 3, 3, 4, 0, 0, 0])
  }
})

test('sparse input and full input produce the same decoded streams and timing', async t => {
  const dir = await workspace(t)
  const tone = join(dir, 'tone.wav')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=400:d=4', tone])
  function inspect(file: string) {
    const { streams } = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_type,avg_frame_rate,duration,nb_frames,start_time',
      '-of', 'json', file,
    ], { encoding: 'utf8' }))
    const hashes = execFileSync('ffmpeg', [
      '-v', 'error', '-i', file, '-map', '0:v', '-map', '0:a', '-f', 'streamhash', 'pipe:1',
    ], { encoding: 'utf8' })
    return { streams, hashes }
  }
  for (const [fps, workers] of [[23.976, 1], [30, 3]]) {
    const project: Project = {
      width: 64, height: 32, fps, duration: 96,
      layers: [{
        type: 'rect', id: 'bars', fill: '#75ef72', width: 28,
        x: { keyframes: [[0, 0], [20, 0], [30, 30], [45, 30], [55, 6]] },
      }],
      audio: [{ src: tone, start: 9, duration: 70 }],
    }
    const sparse = join(dir, `sparse-${fps}.mp4`)
    const full = join(dir, `full-${fps}.mp4`)
    const range = { start: 5, end: 90, workers }
    await renderRange(project, dir, sparse, range)
    // An invisible continuously moving layer forces a raw transfer every frame.
    project.layers.push({
      type: 'rect', id: 'clock', fill: '#000', opacity: 0,
      x: { keyframes: [[0, 0], [96, 96]] },
    })
    assert.equal([...frameRuns(project, 5, 90)].length, 85)
    await renderRange(project, dir, full, range)
    const result = inspect(sparse)
    assert.equal(result.streams[0].nb_frames, '85')
    assert.equal(result.streams[1].codec_type, 'audio')
    assert.deepEqual(result, inspect(full))
  }
})

test('many short holds and a long final hold survive the filter size limit', async t => {
  const dir = await workspace(t)
  const output = join(dir, 'cuts.mp4')
  const project: Project = {
    width: 64, height: 32, fps: 30, duration: 360,
    layers: [{
      type: 'rect', id: 'cuts', fill: '#fff',
      opacity: { ease: 'step', keyframes: Array.from({ length: 140 }, (_, i) => [2 * i, i % 2]) },
    }],
  }
  await renderRange(project, dir, output)
  const levels = grayFrames(output, project).map(value => Math.round(value / 255))
  assert.deepEqual(levels, Array.from({ length: 360 }, (_, i) => Math.min(139, Math.floor(i / 2)) % 2))
})

test('workers deliver frames in order and honor the exclusive out point', async t => {
  const dir = await workspace(t)
  const output = join(dir, 'fade.mp4')
  const project: Project = {
    width: 64, height: 32, fps: 12, duration: 16,
    layers: [{ type: 'rect', id: 'fade', fill: '#fff', opacity: { keyframes: [[0, 0], [15, 1]] } }],
  }
  await renderRange(project, dir, output, { start: 2, end: 14, workers: 3 })
  const values = grayFrames(output, project)
  assert.equal(values.length, 12)
  for (const [i, value] of values.entries()) assert.ok(Math.abs(value - 17 * (i + 2)) < 5)
})

test('nested clip timing matches stills, audio tracks and a cut through the clip', async t => {
  const dir = await workspace(t)
  const source = 'source clip.mp4'
  const movie = join(dir, 'movie.mp4')
  const cut = join(dir, 'cut.mp4')
  const mixed = join(dir, 'mixed.mp4')
  // Ten frames of increasing brightness and a test tone with known amplitude.
  const input = Buffer.concat(Array.from({ length: 10 }, (_, i) => Buffer.alloc(160 * 120 * 3, 25 * i)))
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s:v', '160x120', '-framerate', '10',
    '-i', 'pipe:0', '-f', 'lavfi', '-i', 'sine=f=1000:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264',
    '-c:a', 'aac', join(dir, source),
  ], { input })
  const project: Project = {
    width: 160, height: 120, fps: 10, duration: 12,
    layers: [{
      type: 'group', id: 'group', start: 1, duration: 8,
      children: [{ type: 'video', id: 'clip', src: source, trim: 0.2, start: 1, volume: 0.5 }],
    }],
    audio: [{ src: source, start: 8, duration: 3, trim: 0.1, volume: 0.25 }],
  }
  await renderRange(project, dir, movie)
  const frames = grayFrames(movie, project)
  assert.equal(frames.length, 12)
  for (const [i, value] of frames.entries()) {
    const expected = i >= 2 && i < 9 ? 25 * i : 0
    assert.ok(Math.abs(value - expected) < 5, `Frame ${i} has brightness ${value}`)
  }
  const still = (await videoFrames(project, dir, 5)).get('clip')
  assert.ok(still && 'getContext' in still)
  assert.ok(Math.abs(still.getContext('2d').getImageData(0, 0, 1, 1).data[0] - frames[5]) < 5)

  const level = audioLevels(movie)
  assert.ok(level(0.05) < 0.001)
  assert.ok(level(0.5) > 0.015)
  assert.ok(level(0.82) > level(0.5) * 1.25)
  assert.ok(level(1.02) > 0.008)
  assert.ok(level(1.12) < 0.001)

  const range = { start: 4, end: 12 }
  await renderRange(project, dir, cut, { ...range, mute: true })
  await muxAudio(project, dir, cut, mixed, range)
  const cutFrames = grayFrames(mixed, project)
  assert.equal(cutFrames.length, 8)
  for (const [i, value] of cutFrames.entries()) assert.ok(Math.abs(value - frames[i + 4]) < 5)
  const cutLevel = audioLevels(mixed)
  assert.ok(cutLevel(0.05) > 0.015)
  assert.ok(cutLevel(0.72) < 0.001)
})

test('failed renders leave previous output intact without stray partial files', async t => {
  const dir = await workspace(t)
  const file = join(dir, 'previous.mp4')
  await writeFile(file, 'original')
  const project: Project = {
    width: 64, height: 32, fps: 10, duration: 2,
    layers: [{ id: 'photo', type: 'image', src: 'missing.png' }],
  }
  await assert.rejects(renderRange(project, dir, file, { workers: 2 }), /missing\.png/)
  await assert.rejects(renderRange(project, dir, file, { start: 2 }), /range/)
  await assert.rejects(renderRange({ ...project, layers: [] }, dir, file, { preset: 'unknown' }), /preset/i)
  assert.equal(await readFile(file, 'utf8'), 'original')
  assert.deepEqual(await readdir(dir), ['previous.mp4'])
})
