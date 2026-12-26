import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { renderCached } from '../src/reuse.js'
import { assetHasher, parallel, renderSegments } from '../src/segments.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-parallel-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const project: Project = { width: 32, height: 32, fps: 24, duration: 9, layers: [] }
  return { dir, project, output: join(dir, 'out.mp4'), cache: join(dir, 'cache') }
}

test('bound active jobs, stop scheduling after an error and wait for encoders to finish', async () => {
  const started: number[] = []
  const completed: number[] = []
  await assert.rejects(parallel(20, 3, async i => {
    started.push(i)
    if (i === 1) throw new Error('encoder failed')
    await setImmediate()
    completed.push(i)
  }), /encoder failed/)
  assert.deepEqual(started, [0, 1, 2])
  assert.deepEqual(completed, [0, 2])
})

test('share pending checksums across path aliases and refresh them on the next render', async t => {
  const { dir } = await workspace(t)
  const file = join(dir, 'source')
  await writeFile(file, 'blue')
  const hash = assetHasher(dir)
  const pending = hash('source')
  assert.equal(pending, hash('./source'))
  assert.equal(pending, hash(file))
  const before = await pending
  await writeFile(file, 'teal')
  assert.notEqual(await assetHasher(dir)('source'), before)
})

test('assemble parallel misses and hits in timeline order and reuse the movie with a different job limit', async t => {
  const { dir, project, output, cache } = await workspace(t)
  project.layers = ['#f00', '#0f0', '#00f'].map((fill, i) => ({
    id: String(i), type: 'rect', fill, start: i * 3, duration: 3,
  }))
  const options = { cache, chunk: 3, jobs: 3 }
  await renderSegments(project, dir, '', { ...options, part: '2/3' })
  assert.deepEqual(await renderCached(project, dir, output, options),
    { hits: 1, rendered: 2, total: 3, reused: false })
  const frames = execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-vf', 'scale=1:1',
    '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { windowsHide: true })
  assert.equal(frames.length, 27)
  for (let i = 0; i < 9; i++) assert.ok(frames[3 * i + Math.floor(i / 3)] > 200)
  assert.equal((await renderCached(project, dir, output, { ...options, jobs: 1, quality: 'standard' })).reused, true)
  for (const jobs of [0, -1, 1.5, 33, Infinity, NaN]) {
    await assert.rejects(renderCached(project, dir, output, { ...options, jobs }), /--jobs/)
    await assert.rejects(renderSegments(project, dir, '', { ...options, jobs, part: '1/1' }), /--jobs/)
  }
  assert.deepEqual(await renderSegments(project, dir, '', { ...options, part: '4/4' }),
    { hits: 0, rendered: 0, total: 0 })
})

test('quality invalidates both cache levels even at equal CRF, and join reports the first gap', async t => {
  const { dir, project, output, cache } = await workspace(t)
  const options = { cache, chunk: 5, jobs: 2, crf: 15 }
  for (const quality of ['standard', 'high', 'studio'] as const) {
    await assert.rejects(renderCached(project, dir, output, { ...options, quality, join: true }), /chunk 1 \(frames 0\.\.4\)/)
    assert.deepEqual(await renderCached(project, dir, output, { ...options, quality }),
      { hits: 0, rendered: 2, total: 2, reused: false })
  }
  assert.equal((await renderCached(project, dir, output, { ...options, quality: 'high', crf: undefined })).reused, true)
  assert.deepEqual(await renderSegments(project, dir, output, { ...options, quality: 'studio', join: true }),
    { hits: 2, rendered: 0, total: 2 })
})

test('parallel failure leaves the destination intact and only publishes complete chunks', async t => {
  const { dir, project, output, cache } = await workspace(t)
  await writeFile(output, 'original')
  project.layers = [{ type: 'image', id: 'bad', src: 'absent.svg', start: 3, duration: 3 }]
  const options = { cache, chunk: 3, jobs: 2 }
  await assert.rejects(renderCached(project, dir, output, options), /absent\.svg/)
  assert.equal(await readFile(output, 'utf8'), 'original')
  const published = await readdir(cache)
  for (const file of published) assert.match(file, /^[a-f0-9]{64}\.[a-f0-9]{64}\.mp4$/)
  project.layers = []
  assert.equal((await renderSegments(project, dir, output, options)).hits, published.length)
})
