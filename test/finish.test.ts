import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

const clock = { width: 128, height: 72, duration: 20, fps: 10 }
const shots = ['setup', 'show'].map((id, n) => ({
  id, start: n * 10, end: n * 10 + 10,
  focus: 'Disc', action: 'Change color', result: 'New color', transition: 'Match disc',
}))
const layers = shots.map(({ id, start }, i) => ({
  type: 'ellipse', id, start, duration: 10, x: 44, y: 16, width: 40, height: 40, fill: i ? 'blue' : 'yellow',
}))

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta finish '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const board = join(dir, 'board.json')
  const scene = join(dir, 'scene.json')
  await writeFile(board, JSON.stringify({ ...clock, sections: shots }))
  const write = (items: object[]) => writeFile(scene, JSON.stringify({ ...clock, layers: items }))
  const run = (script: string, ...args: string[]) => spawnSync(process.execPath,
    [resolve('skills/vanta/scripts', script + '.mjs'), board, ...args], { cwd: dir, encoding: 'utf8', windowsHide: true })
  async function accept(n: number, items: object[]) {
    await write(items)
    const review = run('sections', 'review', scene, '--out', join(dir, 's' + n))
    assert.equal(review.status, 0, review.stderr)
    const ok = run('sections', 'accept', JSON.parse(review.stdout).report, '--note', 'Tested the settled color')
    assert.equal(ok.status, 0, ok.stderr)
  }
  const finish = (...args: string[]) => run('finish', scene, '--out', 'deliver', ...args)
  return { dir, accept, finish, write }
}

test('finishing catches changes to earlier approved frames even after the last shot was accepted', async t => {
  const { accept, finish, write } = await setup(t)
  await accept(0, layers.slice(0, 1))
  assert.match(finish('--silent').stderr, /accept section.*show/)
  await accept(1, [{ ...layers[0], fill: 'red' }, layers[1]])
  assert.match(finish('--silent').stderr, /setup.*changed at frame 0/)
  await write(layers)
  assert.match(finish('--silent').stderr, /frozen JSON/)
})

test('mixes a section-relative cue at the right wall time in a retimed export', async t => {
  const { dir, accept, finish } = await setup(t)
  await accept(0, layers.slice(0, 1))
  await accept(1, layers)
  assert.match(finish().stderr, /--score/)
  const audio = join(dir, 'sound')
  await mkdir(audio)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=750:duration=0.3', join(audio, 'tap.wav')])
  const track = (at: number) => writeFile(join(audio, 'mix.json'), JSON.stringify({
    normalize: false, cues: [{ src: 'tap.wav', section: 'show', at }],
  }))
  await track(10)
  assert.match(finish('--score', 'sound/mix.json').stderr, /Invalid local cue/)
  await track(3)
  const out = finish('--score', 'sound/mix.json', '--height', '144', '--fps', '20', '--poster', '12')
  assert.equal(out.status, 0, out.stderr)
  const { movie, reviewed, report } = JSON.parse(out.stdout)
  assert.deepEqual(reviewed, { sections: 2, samples: 6 })
  const result = JSON.parse(await readFile(report, 'utf8'))
  assert.equal(result.poster.frame, 24)
  assert.equal(result.video.frames, 40)
  assert.equal(result.video.height, 144)
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', movie, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'])
  const peak = (at: number) => {
    let max = 0
    for (let i = at * 8000; i < at * 8000 + 400; i++) max = Math.max(max, Math.abs(pcm.readInt16LE(i * 2)))
    return max
  }
  assert.ok(peak(0.7) < 10)
  assert.ok(peak(1.4) > 500)
  assert.ok(peak(1.8) < 10)
  assert.notEqual(finish('--silent').status, 0, 'an existing directory must be preserved')
})
