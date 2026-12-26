import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'

const script = resolve('skills/vanta/scripts/sections.mjs')
const cli = resolve('dist/src/cli.js')
const clock = { width: 128, height: 72, duration: 10, fps: 10 }
const section = { id: 'check', start: 0, end: 10, representativeFrame: 7, focus: 'Claim',
  action: 'Open citation', result: 'Source appears', transition: 'Hold', intendedCrops: ['name', 'badge', 'panel'] }
const campaign = { product: 'Reader', audience: 'Editors', promise: 'Check a claim', source: 'Approved reference',
  proof: 'check', action: 'Open citation', cta: 'Try it', sound: 'Silent', reconstruction: 'Redrawn for zoom' }
const rebuild = { reference: 'refs/ui.png', layers: ['badge', 'name'] }
const badge = { type: 'rect', id: 'badge', width: 80, height: 28, fill: '#003322' }
const name = { type: 'text', id: 'name', text: 'Source', fontSize: 12, x: 6, y: 5 }
const panel = { type: 'group', id: 'panel', x: 24, y: 10, width: 80, height: 28, clip: true,
  start: 4, duration: 4, children: [badge, { ...name, start: 3 }] }

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-ui-review-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'refs'))
  await mkdir(join(dir, 'work'))
  const board = join(dir, 'board.json')
  const source = join(dir, 'work/scene.json')
  const ref = join(dir, rebuild.reference)
  const png = createCanvas(128, 72).toBuffer('image/png')
  await writeFile(ref, png)
  const plan = (fields: object) => writeFile(board, JSON.stringify({ ...clock, sections: [section], campaign: fields }))
  const scene = (layers: object[]) => writeFile(source, JSON.stringify({ ...clock, layers }))
  await plan({ ...campaign, rebuild })
  await scene([panel])
  const run = (...args: string[]) => spawnSync(process.execPath, [script, board, ...args], { encoding: 'utf8', windowsHide: true })
  let pass = 0
  const review = (...args: string[]) => run('review', source, '--out', join(dir, 'pass-' + ++pass), ...args)
  return { ref, png, plan, scene, run, review }
}

test('a reconstruction pins the board-relative reference and editable ids at the chosen frame', async t => {
  const { ref, png, run, review } = await setup(t)
  const result = review()
  assert.equal(result.status, 0, result.stderr)
  const { report } = JSON.parse(result.stdout)
  const { proof } = JSON.parse(await readFile(report, 'utf8'))
  assert.equal(proof.at, 7)
  assert.deepEqual(proof.rebuild, { ...rebuild, sha256: createHash('sha256').update(png).digest('hex') })
  assert.equal(proof.reconstruction, campaign.reconstruction)
  await writeFile(ref, 'changed reference')
  assert.match(run('accept', report, '--note', 'Source visible', '--hook-note', 'Verify a claim').stderr, /Storyboard changed/)
})

test('media, containers, inactive and clipped controls cannot satisfy rebuild proof', async t => {
  const { scene, review } = await setup(t)
  const hidden = { keyframes: [[0, 1], [3, 0]] }
  for (const layer of [
    { ...panel, opacity: hidden },
    { ...panel, scale: hidden },
    { ...panel, duration: 3 },
    { ...panel, x: 140 },
    { ...panel, children: [badge] },
    { ...panel, children: [badge, { ...name, text: '  ' }] },
    { ...panel, children: [badge, { id: 'name', type: 'image', src: '../refs/ui.png' }] },
    { ...panel, children: [badge, { id: 'name', type: 'group', children: [] }] },
    { ...panel, children: [badge, { ...name, x: 85 }] }, // In the viewport, but outside the panel clip.
  ]) {
    await scene([layer])
    const result = review()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /visible editable layer .* at proof frame 7/)
  }
  await scene([{ ...panel, children: [badge, { ...name, x: 85 }] }])
  assert.match(review('--cli', cli).stderr, /visible editable layer .* at proof frame 7/)
})

test('validate rebuild declarations without requiring them on old reconstruction boards', async t => {
  const { ref, plan, run, review } = await setup(t)
  for (const bad of [null, {}, { ...rebuild, reference: ref }, { ...rebuild, layers: [] },
    { ...rebuild, layers: ['badge', 'badge'] }, { ...rebuild, layers: [' '] }]) {
    await plan({ ...campaign, rebuild: bad })
    assert.match(run('next').stderr, /campaign.rebuild/)
  }
  await plan({ ...campaign, reconstruction: undefined, capture: rebuild.reference, rebuild })
  assert.match(run('next').stderr, /campaign.rebuild/)
  await plan(campaign)
  const result = review()
  assert.equal(result.status, 0, result.stderr)
  const { proof } = JSON.parse(await readFile(JSON.parse(result.stdout).report, 'utf8'))
  assert.equal(proof.rebuild, undefined)
})
