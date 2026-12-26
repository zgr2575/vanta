import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draft, outputProject, prepare, renderRange, sample, validateProject } from '../src/index.js'
import type { Project } from '../src/types.js'

const source: Project = {
  width: 320, height: 180, fps: 30, duration: 60, background: '#000',
  layers: [{ type: 'group', id: 'vanta-output', start: 2, duration: 35, children: [
    { type: 'rect', id: 'box', start: 1, width: 12, height: 12, x: { keyframes: [[0, 0], [20, 40]] },
      shadow: { color: 'white', x: 20 }, fill: 'red' },
  ] }],
  audio: [{ src: 'file.wav', start: 10, duration: 30, trim: 0.3 }],
}

test('native output scaling preserves geometry and interpolates local time between source frames', async () => {
  const p = outputProject(source, { fps: 60, scale: 2 })
  validateProject(p)
  assert.equal(p.duration, 120)
  assert.deepEqual(p.audio, [{ src: 'file.wav', start: 20, duration: 60, trim: 0.3 }])
  const root = p.layers[0]
  assert.ok(root.type === 'group' && root.children[0].type === 'group')
  assert.equal(sample(root.children[0].children[0].x, 1), 1)
  const renderer = await prepare(p, '.')
  const { canvas, bounds } = renderer.draw(7, undefined, true)
  assert.equal(bounds.find(layer => layer.id === 'box')!.x, 2)
  const ctx = canvas.getContext('2d')
  assert.deepEqual([...ctx.getImageData(50, 10, 1, 1).data], [255, 255, 255, 255])
  assert.equal(source.layers[0].start, 2)
  assert.equal(source.audio![0].duration, 30)
  assert.equal(outputProject(source, { height: 2160 }).width, 3840)
  assert.throws(() => outputProject(source, { fps: 48 }))
  assert.throws(() => outputProject(source, { scale: 1000 }))
  assert.throws(() => outputProject(source, { height: 720, draft: true }))
})

test('proxy opts into smaller video decodes, preserving a source override', () => {
  const p = draft({ ...source, layers: [
    { id: 'a', type: 'video', src: 'a.mp4' },
    { id: 'b', type: 'video', src: 'b.mp4', decodeSize: 'source' },
  ] })
  const group = p.layers[0]
  assert.ok(group.type === 'group')
  assert.deepEqual(group.children.map(layer => 'decodeSize' in layer && layer.decodeSize), ['display', 'source'])
})

test('high and studio convert Rec.709 correctly for moving frames and holds', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-colors-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  const p: Project = { width: 128, height: 72, duration: 12, fps: 30, background: '#00ff00', layers: [] }
  for (const quality of ['high', 'studio'] as const) {
    const file = join(dir, quality + '.mp4')
    if (quality === 'studio') p.layers.push({ id: 'dot', type: 'rect', width: 4, height: 4, fill: '#fff',
      x: {keyframes: [[0,0], [11,50]]} })
    await renderRange(p, dir, file, { quality })
    const { streams: [info] } = JSON.parse(execFileSync('ffprobe',
      ['-v','error','-show_streams','-of','json',file], {encoding:'utf8'}))
    assert.equal(info.pix_fmt, quality === 'high' ? 'yuv420p' : 'yuv444p')
    for (const field of ['color_space', 'color_transfer', 'color_primaries']) assert.equal(info[field], 'bt709')
    assert.equal(+info.nb_frames, 12)
    const rgb = execFileSync('ffmpeg', ['-v','error','-i',file,'-vf','crop=2:2:40:40','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-'])
    assert.ok(rgb[0] < 4 && rgb[1] > 251 && rgb[2] < 4, rgb.toString('hex'))
  }
})
