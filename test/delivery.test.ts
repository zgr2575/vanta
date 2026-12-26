import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

const script = resolve('skills/vanta/scripts/delivery.mjs')
const board = {
  width: 96, height: 54, fps: 10, duration: 10,
  campaign: { proof: 'change' },
  sections: [{ id: 'before', start: 0, end: 5 }, { id: 'change', start: 5, end: 10, representativeFrame: 7 }],
}
const tone = 'sine=frequency=440:duration=1:sample_rate=48000'

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta delivery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'plan.json')
  await writeFile(file, JSON.stringify(board))
  let index = 0
  function encode(audio = tone, format = '96x54:r=10') {
    const movie = join(dir, `test clip ${++index}.mp4`)
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-f', 'lavfi', '-i', `testsrc2=s=${format}:d=1`,
      ...(audio ? ['-f', 'lavfi', '-i', audio, '-c:a', 'aac'] : []),
      '-c:v', 'libx264', '-threads', '1', movie], { windowsHide: true })
    return movie
  }
  function run(movie: string, ...args: string[]) {
    const out = join(dir, `check ${++index}`)
    const result = spawnSync(process.execPath, [script, file, movie, '--out', out, ...args], { encoding: 'utf8', windowsHide: true })
    return { ...result, out }
  }
  const report = async (out: string) => JSON.parse(await readFile(join(out, 'report.json'), 'utf8'))
  return { file, encode, run, report }
}

// Compare decoded RGB rather than PNG compression or metadata.
function pixels(file: string, filter: string) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-vf', filter,
    '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { windowsHide: true })
}

test('delivery maps storyboard sections to encoded frames and picks the proof poster', async t => {
  const { encode, run, report } = await setup(t)
  const movie = encode()
  const checked = run(movie)
  assert.equal(checked.status, 0, checked.stderr)
  const result = await report(checked.out)
  assert.equal(result.video.frames, 10)
  assert.equal(result.audio.silent, false)
  assert.deepEqual(result.sheet.cells.map((c: { frame: number }) => c.frame), [0, 2, 7, 9])
  assert.equal(result.poster.section, 'change')
  assert.deepEqual(pixels(join(checked.out, 'poster.png'), 'null'), pixels(movie, "select='eq(n,7)'"))
  const sheet = await readFile(join(checked.out, 'sheet.png'))
  assert.equal(sheet.subarray(1, 4).toString(), 'PNG')
  assert.notEqual(run(movie, '--out', checked.out).status, 0)
  assert.deepEqual(await readFile(join(checked.out, 'sheet.png')), sheet)
})

test('delivery follows output scaling and higher frame rates, including an explicit poster', async t => {
  const { encode, run, report } = await setup(t)
  const movie = encode(tone, '114x64:r=20')
  assert.match(run(movie).stderr, /96×54/)
  assert.match(run(movie, '--height', '64').stderr, /10 fps/)
  const checked = run(movie, '--height', '64', '--fps', '20', '--poster', '3')
  assert.equal(checked.status, 0, checked.stderr)
  const result = await report(checked.out)
  assert.deepEqual(result.sheet.cells.map((c: { frame: number }) => c.frame), [0, 4, 6, 14, 19])
  assert.equal(result.poster.boardFrame, 3)
  assert.equal(result.poster.frame, 6)
  assert.deepEqual(pixels(join(checked.out, 'poster.png'), 'null'), pixels(movie, "select='eq(n,6)'"))
})

test('delivery distinguishes missing audio, a silent track and an intentional mute', async t => {
  const { encode, run } = await setup(t)
  const muted = encode('')
  const silence = encode('anullsrc=r=48000:cl=stereo:d=1')
  assert.match(run(muted).stderr, /Missing audio/)
  assert.match(run(silence).stderr, /Silent audio/)
  for (const clip of [muted, silence]) {
    const result = run(clip, '--silent')
    assert.equal(result.status, 0, result.stderr)
  }
  assert.match(run(encode(), '--silent').stderr, /Expected silence/)
})

test('delivery fails on an incomplete soundtrack or wrong frame count and leaves a diagnostic', async t => {
  const { encode, run, report, file } = await setup(t)
  const short = run(encode('sine=frequency=220:duration=0.4'))
  assert.equal(short.status, 1)
  assert.match((await report(short.out)).error, /Audio timing mismatch/)
  await writeFile(file, JSON.stringify({ ...board, duration: 12, sections: [{ id: 'change', start: 0, end: 12 }] }))
  const result = run(encode())
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Expected 12 frames, decoded 10/)
})
