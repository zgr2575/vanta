import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { beats, db, mixScore } from '../src/kit/audio.js'

const clock = { fps: 30, duration: 90 }

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta score-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const picture = join(dir, 'input.mp4')
  const output = join(dir, 'output.mp4')
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=s=128x72:r=30:d=3',
    '-f', 'lavfi', '-i', 'sine=f=700:r=48000:d=3', '-map', '0:v', '-c:v', 'libx264', picture,
    '-map', '1:a', join(dir, 'tone.wav'),
    '-map', '1:a', '-af', 'adelay=125:all=1', '-c:a', 'aac', join(dir, 'delayed.m4a'),
  ])
  return { picture, output, dir }
}

function measure(file: string) {
  const samples = execFileSync('ffmpeg', [
    '-v', 'error', '-i', file, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-',
  ])
  assert.ok(Math.abs(samples.length / 4 - 144000) < 1024)
  return (seconds: number) => {
    let sum = 0
    const start = Math.round(seconds * 48000)
    for (let n = start; n < start + 480; n++) sum += Math.abs(samples.readFloatLE(n * 4))
    return sum / 480
  }
}

test('score grid rounds absolute beat times without cumulative drift', () => {
  const grid = beats(120, 6)
  assert.equal(grid.at(1), 21)
  assert.equal(grid.bar(2), 126)
  assert.equal(grid.snap(22), 21)
  assert.equal(grid.half(15), 14)
  assert.ok(Math.abs(db(-6) - 0.5) < 0.002)
  assert.throws(() => beats(0))
})

test('a normalized score ending between AAC packets keeps a continuous clock', async t => {
  const { dir, picture, output } = await fixture(t)
  const duration = 158
  // Use a sustained signal so loudnorm has to flush a partial block.
  const video = join(dir, 'uneven.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-stream_loop', '1', '-i', picture,
    '-frames:v', String(duration), '-c:v', 'copy', video])
  await mixScore({ fps: 30, duration }, dir, video, output, {
    normalize: true, music: [{ src: 'tone.wav' }, { src: 'tone.wav', enterAt: 78 }],
  })
  const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
    '-show_packets', '-show_entries', 'packet=pts,duration', '-of', 'json', output])
  const { packets } = JSON.parse(pts.toString())
  assert.ok(packets.length > 200)
  for (let i = 1; i < packets.length; i++) assert.equal(packets[i].pts - packets[i - 1].pts, 1024)
  const end = packets.at(-1)
  assert.ok(Math.abs(end.pts + end.duration - duration * 1600) < 48)
})

test('cues align their transients after leading silence, rate changes and pre-roll', async t => {
  const { dir, picture, output } = await fixture(t)
  const cue = { src: 'delayed.m4a', leadMs: 125, maxS: 0.35 }
  await mixScore(clock, dir, picture, output, { cues: [{ ...cue, at: 0 }, { ...cue, at: 30, rate: 2 }] })
  const level = measure(output)
  assert.ok(level(0.012) > 0.01)
  assert.ok(level(0.4) < 0.0001)
  assert.ok(level(0.974) < 0.0001)
  assert.ok(level(1.003) > 0.01)
  assert.ok(level(1.33) < 0.0001)
  const hash = (file: string) => execFileSync('ffmpeg', [
    '-v', 'error', '-i', file, '-map', '0:v', '-c', 'copy', '-f', 'hash', '-',
  ]).toString()
  assert.equal(hash(picture), hash(output))
})

test('fades, duck and breath envelopes use the global clock across a delayed bed', async t => {
  const { dir, picture, output } = await fixture(t)
  await mixScore(clock, dir, picture, output, {
    music: { src: 'tone.wav', enterAt: 6, endAt: 84, fadeIn: 9, fadeOut: 9, volume: 0.8,
      duck: [30, 30], duckBy: 0.7, breaths: [60] },
  })
  const level = measure(output)
  const full = level(0.7)
  assert.ok(full > 0.02)
  assert.ok(level(0.1) < 0.001)
  assert.ok(level(0.35) > full * 0.42 && level(0.35) < full * 0.58)
  assert.ok(level(1) > full * 0.26 && level(1) < full * 0.39)
  assert.ok(level(1.9) < full * 0.13)
  assert.ok(level(2.1) > full * 0.95)
  assert.ok(level(2.65) > full * 0.42 && level(2.65) < full * 0.58)
  assert.ok(level(2.9) < 0.001)
})

test('normalization can be enabled and a failed mix preserves an existing destination', async t => {
  const { dir, picture, output } = await fixture(t)
  await mixScore(clock, dir, picture, output, { cues: [{ at: 0, src: 'tone.wav' }], normalize: true })
  assert.ok(measure(output)(0.5) > 0.01)
  await writeFile(output, 'previous')
  await assert.rejects(mixScore(clock, dir, picture, output, { cues: [{ at: 0, src: 'missing.wav' }] }))
  await assert.rejects(mixScore(clock, dir, picture, picture, { cues: [{ at: 0, src: 'tone.wav' }] }), /overwrite/)
  assert.equal(await readFile(output, 'utf8'), 'previous')
  assert.ok(!(await readdir(dir)).some(file => file.startsWith('.vanta-score-')))
})
