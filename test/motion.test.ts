import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { motion } from '../src/motion.js'

async function fixture(t: TestContext, levels: number[]) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta motion-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'fixture.mkv')
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s:v', '160x90', '-i', 'pipe:0',
    '-c:v', 'ffv1', path,
  ], { input: Buffer.concat(levels.map(level => Buffer.alloc(160 * 90, level))) })
  return path
}

test('motion measures holds, cuts and the loop boundary using every decoded frame', async t => {
  const file = await fixture(t, [10, 20, 20, 20, 20, 200, 180])
  const report = await motion(file, true)
  assert.equal(report.frames, 7)
  assert.deepEqual(report.longestHold, { start: 1, frames: 4 })
  assert.deepEqual(report.largestChanges, [
    { frame: 5, delta: 180 }, { frame: 6, delta: 20 }, { frame: 1, delta: 10 },
  ])
  assert.equal(report.meanDelta, 35)
  assert.deepEqual(report.loop, { delta: 170, adjacentMean: 15 })
})

test('motion keeps the largest five changes and reports a hold through the end', async t => {
  const file = await fixture(t, [0, 1, 3, 6, 10, 15, 21, 21, 21])
  const report = await motion(file)
  assert.deepEqual(report.largestChanges.map(change => change.delta), [6, 5, 4, 3, 2])
  assert.deepEqual(report.longestHold, { start: 6, frames: 3 })
  assert.equal(report.loop, undefined)
})

test('a one-frame movie has no interframe changes', async t => {
  const file = await fixture(t, [100])
  const report = await motion(file, true)
  assert.equal(report.frames, 1)
  assert.equal(report.meanDelta, 0)
  assert.equal(report.longestHold, null)
  assert.deepEqual(report.largestChanges, [])
  assert.deepEqual(report.loop, { delta: 0, adjacentMean: 0 })
  await assert.rejects(motion(file + '.missing'), /missing/i)
})
