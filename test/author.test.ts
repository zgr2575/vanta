import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { captions, crossfade, defineProject, sequence } from '../src/author.js'
import { loadProject, ProjectError, validateProject } from '../src/load.js'
import { animate, parseFrame, sample, spring, tween } from '../src/time.js'

const base = { width: 1280, height: 720, duration: 60, fps: 30, layers: [] }

test('curves hold endpoints and step on the exact incoming frame', () => {
  const linear = tween(-10, 10, 4, 'linear', 2)
  assert.deepEqual([0, 2, 3, 4, 5, 6, 7].map(f => sample(linear, f)), [-10, -10, -5, 0, 5, 10, 10])
  const step = tween(5, 7, 3, 'step')
  assert.equal(sample(step, 2), 5)
  assert.equal(sample(step, 3), 7)
  assert.equal(parseFrame('1.5s', 30, 60), 45)
  assert.throws(() => parseFrame('60', 30, 60))
  for (const damping of [10, 20, 30]) {
    const response = animate(121, f => spring(f / 30, 100, damping))
    assert.equal(sample(response, 0), 0)
    assert.ok(Math.abs(sample(response, 120) - 1) < 0.001)
  }
})

test('sequences overlap in parent time and plugins run before export', () => {
  const scenes = crossfade([sequence('a', 0, 32), sequence('b', 0, 32)], 4)
  assert.equal(scenes[1].start, 28)
  assert.equal(sample(scenes[1].opacity, 2), 0.5)
  assert.equal(scenes[1].children[0].start, 0)
  const project = defineProject({ ...base, layers: scenes }, p => ({ ...p, background: 'red' }))
  assert.equal(project.background, 'red')
  validateProject(project)
})

test('plain SRT and WebVTT timestamps become local frame intervals', () => {
  const srt = '1\r\n00:00:01,000 --> 00:00:02,500\r\nOne\r\nTwo\r\n'
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.500 align:left\nOne\nTwo'
  const style = { id: 'cue', fontSize: 32 }
  const cues = captions(srt, 30, style)
  assert.deepEqual(captions(vtt, 30, style), cues)
  assert.deepEqual(cues, [{ id: 'cue-0', start: 30, duration: 45, type: 'text', text: 'One\nTwo', fontSize: 32 }])
  assert.throws(() => captions('broken', 30, style), /Invalid caption/)
})

test('invalid layer combinations, duplicate ids and bad keyframes are actionable', () => {
  const layer = { type: 'rect', id: 'one', fill: '#fff' } as const
  const withProps = (props: object) => validateProject({ ...base, layers: [{ ...layer, ...props }] })
  assert.throws(() => withProps({ children: [] }), /children/)
  assert.throws(() => withProps({ x: { keyframes: [[2, 1], [2, 3]] } }), /increase/)
  assert.throws(() => withProps({ y: { keyframes: [[0, 'no']] } }), /keyframes\/0\/1/)
  assert.throws(() => validateProject({ ...base, layers: [layer, sequence('two', 0, 30, layer)] }), /Duplicate/)
  assert.throws(() => validateProject({ ...base, duration: 1e20 }), /duration/)
})

test('load JSON with line numbers and reload changed CommonJS entries', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-loader-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const json = join(dir, 'scene.json')
  await writeFile(json, JSON.stringify({ ...base, width: -1 }, null, 2))
  await assert.rejects(loadProject(json), (error: ProjectError) => error.path === '/width' && error.line === 2)
  for (const duration of [30, 60]) {
    const cjs = join(dir, 'scene.cjs')
    await writeFile(cjs, 'module.exports = ' + JSON.stringify({ ...base, duration }))
    assert.equal((await loadProject(cjs)).duration, duration)
  }
})
