import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { mediaDuration, probeProject } from '../src/probe.js'
import type { Project } from '../src/types.js'

const base: Project = { width: 128, height: 72, duration: 60, fps: 30, layers: [] }

async function fixtures(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta probe-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=size=128x72:rate=30:duration=1',
    '-f', 'lavfi', '-i', 'sine=frequency=500:duration=1',
    '-map', '0:v', '-c:v', 'libx264', join(dir, 'silent video.mp4'),
    '-map', '1:a', join(dir, 'audio.wav'),
  ])
  return dir
}

test('duration and stream diagnostics distinguish an audio file from silent video', async t => {
  const dir = await fixtures(t)
  const src = 'silent video.mp4'
  assert.equal(await mediaDuration(join(dir, src)), 1)
  assert.equal(await mediaDuration(join(dir, 'audio.wav')), 1)
  const issues = await probeProject({
    ...base,
    layers: [{
      id: 'section', type: 'group', start: 3,
      children: [
        { id: 'silent', type: 'video', src, start: 4, volume: 0.5 },
        { id: 'silent-again', type: 'video', src },
        { id: 'voice', type: 'video', src: 'audio.wav' },
      ],
    }],
    audio: [{ src }],
  }, dir)
  assert.deepEqual(issues.map(({ code, path, frame }) => [code, path, frame]), [
    ['missing-audio', '/layers/0/children/0/volume', 7],
    ['missing-video', '/layers/0/children/2/src', 3],
    ['missing-audio', '/audio/0/src', 0],
  ])
  assert.ok(issues.every(issue => issue.severity === 'error'))
})

test('media checks respect source trim, explicit cuts, natural endings and parent windows', async t => {
  const dir = await fixtures(t)
  const src = 'audio.wav'
  const issues = await probeProject({
    ...base, layers: [{
      type: 'group', id: 'scene', duration: 20, children: [
        { type: 'video', id: 'clipped', src: 'silent video.mp4', duration: 60 },
      ],
    }],
    audio: [
      { src }, // sound ends naturally
      { src, start: 45, duration: 15 }, // authored cut
      { src, trim: 0.75, duration: 30 },
      { src, start: 45 },
      { src, trim: 1 },
      { src, start: 45, volume: 0 },
      { src, trim: 0.5, start: 45 },
    ],
  }, dir)
  assert.deepEqual(issues.map(({ code, path, severity }) => [code, path, severity]), [
    ['short-audio', '/audio/2/duration', 'warning'],
    ['truncated-audio', '/audio/3/src', 'warning'],
    ['trim-out-of-range', '/audio/4/trim', 'error'],
  ])
})

test('unreadable and missing media produce actionable errors', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta broken-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'bad.wav'), 'not media')
  await assert.rejects(mediaDuration(join(dir, 'bad.wav')))
  const issues = await probeProject({
    ...base, audio: [{ src: 'bad.wav' }, { src: 'absent.wav' }, { src: 'bad.wav' }],
  }, dir)
  assert.deepEqual(issues.map(issue => issue.code), ['invalid-media', 'missing-asset', 'invalid-media'])
})
