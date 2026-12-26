import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'

const script = resolve('skills/vanta/scripts/sections.mjs')
const cli = resolve('dist/src/cli.js')
const clock = { width: 128, height: 72, fps: 10, duration: 30 }
const scene = { ...clock, layers: [{ id: 'surface', type: 'rect', fill: '#222' }] }
const section = { id: 'frame', start: 0, end: 30, focus: 'Editor', action: 'Select', result: 'Highlighted', transition: 'Cut' }

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta section-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const board = join(dir, 'board.json')
  const film = join(dir, 'film.json')
  await writeFile(film, JSON.stringify(scene))
  const plan = (sections: object[], extra = {}) => writeFile(board, JSON.stringify({ ...clock, sections, ...extra }))
  const run = (...args: string[]) => spawnSync(process.execPath, [script, board, ...args], { encoding: 'utf8', windowsHide: true })
  const ok = (...args: string[]) => {
    const r = run(...args)
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  return { dir, film, plan, run, ok }
}

test('flag up to five unique project frames in the active section and check each beat', async t => {
  const { dir, film, plan, run, ok } = await setup(t)
  for (const beats of [null, 'bad', ['12'], [9.5], [29, 29], [9], [30], [10, 11, 12, 13, 14, 15]]) {
    await plan([{ ...section, end: 10 }, { ...section, id: 'second', start: 10, beats }])
    assert.match(run('next').stderr, /beats/)
  }
  await plan([{ ...section, representativeFrame: 12, beats: [29, 12, 5, 0, 15] }])
  const out = join(dir, 'pass')
  const result = ok('review', film, '--out', out)
  const report = JSON.parse(await readFile(result.report, 'utf8'))
  assert.deepEqual(report.frames, [0, 5, 12, 15, 29])
  assert.deepEqual(report.checks.map((item: { frame: number }) => item.frame), report.frames)
  assert.equal(result.play, undefined)
  assert.equal(new Set(result.images).size, result.images.length)
  assert.ok(result.images.includes('strip-2-7.png'))
  assert.ok(result.images.includes('strip-26-4.png'))
  await writeFile(join(out, 'strip-2-7.png'), 'stale')
  assert.match(run('accept', result.report, '--note', 'Clicked the row.').stderr, /Changed evidence/)

  // The only broken frame is a requested beat, outside the default samples.
  await writeFile(film, JSON.stringify({ ...clock, layers: [{ ...scene.layers[0], start: 5, duration: 1, x: 200 }] }))
  assert.match(run('review', film, '--out', join(dir, 'broken')).stderr, /Failed check at 5/)
})

test('muted drafts include at most half a second from the previous section and pin the file', async t => {
  const { dir, film, plan, run, ok } = await setup(t)
  await plan([
    { ...section, end: 16 }, { ...section, id: 'press', start: 16, end: 18 }, { ...section, id: 'answer', start: 18 },
  ], { hook: { audience: 'Designer', firstFrame: 'Cursor', stakes: 'Deadline', question: 'Ready?', payoff: 'answer' } })
  // Distinct colour windows make a shifted excerpt observable even if the frame count still matches.
  await writeFile(film, JSON.stringify({ ...clock, layers: [
    { id: 'red', type: 'rect', fill: 'red', duration: 16 },
    { id: 'blue', type: 'rect', fill: 'blue', start: 16, duration: 2 },
    { id: 'green', type: 'rect', fill: 'lime', start: 18 },
  ] }))
  for (const [i, [start, end]] of [[0, 16], [11, 18], [16, 30]].entries()) {
    const out = join(dir, String(i))
    const review = ok('review', film, '--play', '--out', out, ...(i === 1 ? ['--cli', cli] : []))
    const file = join(out, 'play.mp4')
    const bytes = await readFile(file)
    assert.deepEqual(review.play, { file: 'play.mp4', start, end, sha256: createHash('sha256').update(bytes).digest('hex') })
    assert.deepEqual(JSON.parse(await readFile(review.report, 'utf8')).play, review.play)
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], { encoding: 'utf8' })
    assert.equal(probe.status, 0, probe.stderr)
    const streams = JSON.parse(probe.stdout).streams
    assert.equal(streams.length, 1)
    assert.deepEqual([streams[0].codec_type, streams[0].width, streams[0].height, +streams[0].nb_frames],
      ['video', 64, 36, end - start])
    const frames = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=1:1,format=rgb24', '-f', 'rawvideo', '-'])
    assert.equal(frames.status, 0, frames.stderr.toString())
    for (let n = start; n < end; n++) {
      const channel = n < 16 ? 0 : n < 18 ? 2 : 1
      assert.ok(frames.stdout[(n - start) * 3 + channel] > 200, 'Unexpected color at ' + n)
    }
    const args = ['accept', review.report, '--note', 'Transition checked', ...(i ? [] : ['--hook-note', 'Ready to publish?'])]
    if (!i) assert.deepEqual(bytes, await readFile(join(out, 'opening.mp4')))
    await writeFile(file, 'changed')
    assert.match(run(...args).stderr, /Changed evidence: play.mp4/)
    await writeFile(file, bytes)
    assert.equal(ok(...args).accepted, i + 1)
  }
})

test('only a visible occurrence of the intended capture satisfies campaign proof', async t => {
  const { dir, film, plan, run, ok } = await setup(t)
  const capture = 'photo.png'
  const canvas = createCanvas(24, 24)
  canvas.getContext('2d').fillRect(0, 0, 24, 24)
  await writeFile(join(dir, capture), canvas.toBuffer('image/png'))
  const campaign = { product: 'Editor', audience: 'Designer', promise: 'Release assets', source: 'Local capture',
    proof: section.id, action: 'Publish', cta: 'Start', sound: 'None', capture }
  await plan([{ ...section, intendedCrops: ['panel', 'image'] }], { campaign })
  const image = { type: 'image', id: 'image', src: capture, width: 24, height: 24 }
  const panel = { type: 'group', id: 'panel', width: 40, height: 40, clip: true, start: 10, children: [image] }
  const hidden = { keyframes: [[0, 1], [5, 0], [6, 1]] }
  const cases = [
    { ...panel, opacity: hidden }, { ...panel, scale: hidden }, { ...panel, x: 160 },
    { ...panel, children: [{ ...image, opacity: hidden }] },
    { ...panel, children: [{ ...image, x: 44 }] }, { ...panel, duration: 5 },
  ]
  for (const [i, layer] of cases.entries()) {
    await writeFile(film, JSON.stringify({ ...clock, layers: [layer] }))
    const r = run('review', film, '--out', join(dir, 'bad' + i), ...(i === 4 ? ['--cli', cli] : []))
    assert.match(r.stderr, /missing at proof frame 15/)
  }
  await writeFile(film, JSON.stringify({ ...clock, layers: [cases[4], { ...image, id: 'shown' }] }))
  const result = ok('review', film, '--out', join(dir, 'good'))
  assert.equal(JSON.parse(await readFile(result.report, 'utf8')).proof.layer, 'shown')
})
