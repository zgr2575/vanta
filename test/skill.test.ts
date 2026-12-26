import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

const review = resolve('skills/vanta/scripts/review.mjs')
const cli = resolve('dist/src/cli.js')
const base = { width: 96, height: 54, fps: 10, duration: 20, layers: [] }

async function setup(t: TestContext, scene: object) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta review-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'my shot.json')
  const out = join(dir, 'review')
  await writeFile(source, JSON.stringify(scene))
  return {
    source, out,
    run: (...args: string[]) => spawnSync(process.execPath, [review, source, '--out', out, ...args], { encoding: 'utf8' }),
    report: async () => JSON.parse(await readFile(join(out, 'report.json'), 'utf8')),
  }
}

test('review samples nested cuts and measures text time within the parent window', async t => {
  const { out, run, report } = await setup(t, { ...base, layers: [
    { type: 'group', id: 'card', start: 4, duration: 10, children: [
      { type: 'text', id: 'title', text: 'Two words', fontSize: 12, x: -4, start: 3, duration: 20 },
      { type: 'text', id: 'late', text: 'Inactive', start: 10 },
    ] },
  ] })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).report, join(out, 'report.json'))
  const data = await report()
  assert.deepEqual(data.beats, [4, 7, 14])
  assert.equal(data.machine.check.framesChecked, 20)
  assert.ok(data.machine.check.warnings > 0)
  assert.equal(data.hints.reading.length, 1)
  assert.equal(data.hints.reading[0].scheduledSeconds, 0.7)
  assert.equal(data.hints.reading[0].words, 2)
  assert.deepEqual(data.hints.outsideCanvas, [{ frame: 7, ids: ['title'], total: 1 }])
  assert.deepEqual(data.artifacts.strips[1], { start: 4, count: 7, file: 'strip-4.png' })
  for (const name of [data.artifacts.sheet, data.artifacts.strips[1].file]) {
    const image = await readFile(join(out, name))
    assert.equal(image.subarray(1, 4).toString(), 'PNG')
  }
  const inspection = JSON.parse(await readFile(join(out, 'inspect-7.json'), 'utf8'))
  assert.equal(inspection.layers[1].id, 'title')
  assert.ok(data.humanReview.length)
})

test('JSON review rebases nested assets and samples without spawning a CLI', async t => {
  const { source, out, report } = await setup(t, { ...base, layers: [
    { type: 'group', id: 'card', children: [{ type: 'image', id: 'icon', src: 'icon.png' }] },
  ] })
  await writeFile(join(dirname(source), 'icon.png'), await readFile('assets/orbit.png'))
  const result = spawnSync(process.execPath, [
    '--permission', '--allow-addons', '--allow-fs-read=*', '--allow-fs-write=' + dirname(source),
    review, source, '--out', out, '--beats', '1,12', '--loop',
  ], { encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  const frozen = JSON.parse(await readFile(join(out, 'scene.json'), 'utf8'))
  assert.equal(frozen.layers[0].children[0].src, '../icon.png')
  const data = await report()
  assert.equal(data.machine.check.framesChecked, base.duration)
  assert.equal(data.artifacts.inspections.length, 4)
  assert.equal(data.artifacts.strips.length, 3)
})

test('code scenes execute only in the check and compile children', async t => {
  const { source, out, report } = await setup(t, base)
  const code = source + '.mjs'
  await writeFile(code, `
    import { appendFileSync } from 'node:fs'
    appendFileSync(new URL('./calls', import.meta.url), process.argv[2] + '\\n')
    console.log('scene output')
    export default ${JSON.stringify(base)}
  `)
  const result = spawnSync(process.execPath, [review, code, '--out', out], { encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).report, join(out, 'report.json'))
  assert.equal(await readFile(join(dirname(source), 'calls'), 'utf8'), 'check\ncompile\n')
  assert.equal((await report()).artifacts.inspections.length, 3)
})

test('explicit beats share the only possible strip on a short loop and motion reads the actual movie', async t => {
  const { source, run, report } = await setup(t, { ...base, duration: 3 })
  const movie = source + '.mp4'
  execFileSync(process.execPath, [cli, 'render', source, '-o', movie])
  const result = run('--cli', cli, '--beats', '2,0,2', '--loop', '--movie', movie)
  assert.equal(result.status, 0, result.stderr)
  const data = await report()
  assert.deepEqual(data.beats, [0, 2])
  assert.deepEqual(data.artifacts.strips, [{ start: 0, count: 3, file: 'strip-0.png' }])
  assert.equal(data.machine.motion.frames, 3)
  assert.equal(data.machine.frameCountMatches, true)
  assert.equal(data.machine.motion.loop.delta, 0)
})

test('check errors stop all rendering and preserve diagnostics', async t => {
  const { out, run, report } = await setup(t, { ...base, audio: [{ src: 'missing.wav' }] })
  assert.equal(run().status, 1)
  assert.equal((await report()).machine.check.errors, 1)
  assert.deepEqual((await readdir(out)).sort(), ['check.json', 'report.json'])
})

test('reject invalid frame lists and preserve existing outputs', async t => {
  const { run, out } = await setup(t, base)
  for (const value of ['1,,2', '1.5', '0,1,2,3,4,5', '20']) {
    const result = run('--beats', value)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /--beats/)
  }
  const prior = await readFile(join(out, 'report.json'))
  assert.match(run().stderr, /empty --out/)
  assert.deepEqual(await readFile(join(out, 'report.json')), prior)
})
