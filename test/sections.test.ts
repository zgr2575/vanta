import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'

const script = resolve('skills/vanta/scripts/sections.mjs')
const format = { width: 64, height: 48, fps: 24, duration: 24 }
const intro = { id: 'intro', start: 0, end: 10, focus: 'Box', action: 'Rise', result: 'At top', transition: 'Cut' }
const outro = { ...intro, id: 'outro', start: 10, end: 24 }
const scene = { ...format, layers: [{ id: 'box', type: 'rect', fill: 'red', duration: 10 }] }

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'section review-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const board = join(dir, 'board.json')
  const source = join(dir, 'film.json')
  const plan = (sections: object[]) => writeFile(board, JSON.stringify({ ...format, sections }))
  await plan([intro, outro])
  await writeFile(source, JSON.stringify(scene))
  function run(...args: string[]) {
    return spawnSync(process.execPath, [script, board, ...args], { encoding: 'utf8', windowsHide: true })
  }
  function success(...args: string[]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  return { dir, board, source, plan, run, success }
}

test('require a complete storyboard before any work', async t => {
  const { dir, plan, run, success } = await setup(t)
  assert.deepEqual(success('next').section, intro)
  for (const sections of [[], [intro], [intro, { ...outro, start: 9 }], [intro, { ...outro, start: 11 }],
    [intro, { ...outro, id: intro.id }], [{ ...intro, action: ' ' }, outro], [{ ...intro, end: 0 }, outro]]) {
    await plan(sections)
    assert.equal(run('next').status, 1)
  }
  assert.equal((await readdir(dir)).length, 2)
})

test('representative frames use project time and stay inside the section', async t => {
  const { plan, run, success } = await setup(t)
  for (const representativeFrame of [9, 24, 12.5, null, '17']) {
    await plan([intro, { ...outro, representativeFrame }])
    assert.match(run('next').stderr, /representativeFrame/)
  }
  await plan([{ ...intro, representativeFrame: 0 }, { ...outro, representativeFrame: 23 }])
  assert.equal(success('next').section.representativeFrame, 0)
})

test('review one section, require evidence and a note, then include its join in the next pass', async t => {
  const { dir, source, plan, success, run } = await setup(t)
  const ending = { ...outro, representativeFrame: 13 }
  await plan([{ ...intro, representativeFrame: 5 }, ending])
  const out = join(dir, 'first')
  const first = success('review', source, '--out', out, '--cli', resolve('dist/src/cli.js'))
  const data = JSON.parse(await readFile(first.report, 'utf8'))
  assert.deepEqual(data.frames, [0, 5, 9])
  assert.ok(data.strips.every((s: { start: number, count: number }) => s.start + s.count <= intro.end))
  assert.equal(success('next').accepted, 0)
  assert.equal(run('review', source, '--out', out).status, 1)
  assert.equal(run('accept', first.report, '--note', ' ').status, 1)
  const evidence = join(out, first.images[0])
  const original = await readFile(evidence)
  await rm(evidence)
  assert.equal(run('accept', first.report, '--note', 'Missing frame').status, 1)
  await writeFile(evidence, original)
  await writeFile(source, JSON.stringify({ ...scene, background: 'black' }))
  assert.match(run('accept', first.report, '--note', 'Stale shot').stderr, /changed/)
  await writeFile(source, JSON.stringify(scene))
  assert.deepEqual(success('accept', first.report, '--note', 'Box reaches top on frame 9').section, ending)
  assert.equal(run('accept', first.report, '--note', 'Skip ahead').status, 1)

  await writeFile(source, JSON.stringify({ ...scene, layers: [...scene.layers, { ...scene.layers[0], id: 'other', start: 10 }] }))
  const second = success('review', source, '--out', join(dir, 'second'))
  const final = JSON.parse(await readFile(second.report, 'utf8'))
  assert.deepEqual(final.strips[0], { start: 7, count: 7 })
  assert.deepEqual(final.frames, [10, 13, 17, 23])
  assert.deepEqual(final.strips[1], { start: 10, count: 7 })
  assert.ok(second.images.includes('frame-13.png'))
  assert.ok(second.images.includes('strip-10-7.png'))
  assert.equal(success('accept', second.report, '--note', 'Reviewed the join and hold').stage, 'final-review')
  assert.equal(success('next').accepted, 2)
})

test('failed checks save diagnostics and cannot advance progress', async t => {
  const { dir, source, success, run } = await setup(t)
  await writeFile(source, JSON.stringify({ ...scene, layers: [{ ...scene.layers[0], x: 1000 }] }))
  const out = join(dir, 'failed')
  assert.equal(run('review', source, '--out', out).status, 1)
  const report = join(out, 'report.json')
  assert.match(JSON.parse(await readFile(report, 'utf8')).error, /offscreen/)
  assert.equal(run('accept', report, '--note', 'Skip failed checks').status, 1)
  assert.equal(success('next').accepted, 0)
})

test('declared camera crops stay in evidence and cannot hide undersized text boxes', async t => {
  const { dir, plan, source, run, success } = await setup(t)
  await plan([{ ...intro, intendedCrops: ['box'] }, outro])
  await writeFile(source, JSON.stringify({ ...scene, layers: [{ ...scene.layers[0], x: -120 }] }))
  const evidence = success('review', source, '--out', join(dir, 'camera'))
  const report = JSON.parse(await readFile(evidence.report, 'utf8'))
  assert.equal(report.checks[0].issues[0].code, 'offscreen')
  await writeFile(source, JSON.stringify({ ...scene, layers: [{ id: 'box', type: 'text', width: 3, text: 'Too long' }] }))
  assert.equal(run('review', source, '--out', join(dir, 'overflow')).status, 1)
})

test('campaign checks pin the UI capture to a frame and detect changed evidence', async t => {
  const { dir, board, source, success, run } = await setup(t)
  const capture = join(dir, 'workspace.png')
  const canvas = createCanvas(64, 48)
  const context = canvas.getContext('2d')
  context.fillStyle = 'red'
  context.fillRect(0, 0, 64, 48)
  await writeFile(capture, canvas.toBuffer('image/png'))
  const campaign = {
    product: 'Notes', audience: 'Editors', promise: 'Check a revision', source: 'Approved editor capture',
    action: 'Compare the title', proof: 'intro', capture: 'workspace.png', cta: 'Review a change', sound: 'Silent',
  }
  await writeFile(board, JSON.stringify({ ...format, campaign, sections: [intro, outro] }))
  assert.match(run('review', source, '--out', join(dir, 'bad')).stderr, /missing at proof frame 5/)
  const layers = [{ id: 'group', type: 'group', start: 2, children: [
    { id: 'editor', type: 'image', src: 'workspace.png', start: 3 },
  ] }]
  await writeFile(source, JSON.stringify({ ...format, layers }))
  const pass = success('review', source, '--out', join(dir, 'good'))
  assert.equal(JSON.parse(await readFile(pass.report, 'utf8')).proof.layer, 'editor')
  assert.deepEqual(pass.hook.frames, [0, 9])
  assert.match(run('accept', pass.report, '--note', 'The edit is in focus').stderr, /--hook-note/)
  context.clearRect(0, 0, 64, 48)
  await writeFile(capture, canvas.toBuffer('image/png'))
  assert.match(run('accept', pass.report, '--note', 'The edit is in focus').stderr, /Storyboard changed/)
})

test('opening review pins a silent excerpt and carries the viewer question to the payoff', async t => {
  const { dir, board, source, run, success } = await setup(t)
  const hook = {
    audience: 'Dispatcher', firstFrame: 'An empty slot beside a queue', stakes: 'A stranded passenger',
    question: 'Can the passenger get a seat?', payoff: 'outro',
  }
  const plan = {
    ...format, fps: 30, duration: 150, hook,
    sections: [{ ...intro, end: 120 }, { ...outro, start: 120, end: 150 }],
  }
  for (const invalid of [{ stakes: ' ' }, { payoff: 'typo' }, { firstFrame: 1 }]) {
    await writeFile(board, JSON.stringify({ ...plan, hook: { ...hook, ...invalid } }))
    assert.match(run('next').stderr, /hook\./)
  }
  await writeFile(board, JSON.stringify(plan))
  await writeFile(source, JSON.stringify({ ...scene, fps: 30, duration: 150 }))
  assert.deepEqual(success('next').hook.frames, [0, 15, 45, 89])
  const out = join(dir, 'opening')
  const result = success('review', source, '--out', out)
  const video = join(out, 'opening.mp4')
  const info = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', video], { encoding: 'utf8' })
  assert.equal(info.status, 0, info.stderr)
  const streams = JSON.parse(info.stdout).streams
  assert.equal(streams.length, 1)
  assert.equal(streams[0].codec_type, 'video')
  assert.equal(+streams[0].nb_frames, 90)
  const note = 'The queue remains readable.'
  const why = 'The empty seat changes the fate of the passenger in line.'
  const args = ['accept', result.report, '--note', note, '--hook-note']
  assert.match(run(...args, note).stderr, /separate/)
  for (const name of ['opening.mp4', 'opening.png']) {
    const file = join(out, name)
    const bytes = await readFile(file)
    assert.ok(bytes.length > 32)
    await writeFile(file, 'replaced')
    assert.match(run(...args, why).stderr, /Changed evidence/)
    await writeFile(file, bytes)
  }
  assert.equal(success(...args, why).revisitHook, why)
  assert.equal(success('next').revisitHook, why)
  const second = success('review', source, '--out', join(dir, 'end'))
  assert.equal(second.hook, undefined)
  assert.equal(success('accept', second.report, '--note', 'Seat filled').revisitHook, why)
})

test('a single frame hook stays in its own section with a CLI override', async t => {
  const { board, source, dir, success } = await setup(t)
  await writeFile(board, JSON.stringify({ ...format, sections: [{ ...intro, end: 1 }, { ...outro, start: 1 }],
    campaign: { product: 'Map', audience: 'Travelers', promise: 'Find a train', source: 'Approved guide',
      proof: 'outro', action: 'Choose route', cta: 'Plan your trip', sound: 'Silent', reconstruction: 'Public guide' } }))
  const first = success('review', source, '--out', join(dir, 'single'), '--cli', resolve('dist/src/cli.js'))
  assert.deepEqual(first.hook.frames, [0])
  assert.equal(first.hook.end, 1)
})

test('one process captures strict evidence and a failed CLI override invalidates the pending pass', async t => {
  const { dir, board, source, run } = await setup(t)
  const result = spawnSync(process.execPath, [
    '--permission', '--allow-addons', '--allow-fs-read=*', '--allow-fs-write=' + dir,
    script, board, 'review', source, '--out', join(dir, 'direct'),
  ], { encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  const { report } = JSON.parse(result.stdout)
  const data = JSON.parse(await readFile(report, 'utf8'))
  assert.deepEqual(data.checks, [0, 5, 9].map(frame => ({ frame, framesChecked: 1, errors: 0, warnings: 0, issues: [] })))
  assert.equal(data.images.length, data.frames.length + data.strips.length)

  const cli = join(dir, 'wrapper.mjs')
  await writeFile(cli, "console.error('wrapper ' + process.argv.slice(2).join(' ')); process.exitCode = 1")
  const failed = run('review', source, '--out', join(dir, 'override'), '--cli', cli)
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /wrapper check .*--at 0 --strict/)
  assert.equal(run('accept', report, '--note', 'Stale pass').status, 1)
})
