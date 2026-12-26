import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { link, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { compare } from '../src/compare.js'
import type { Project } from '../src/types.js'

const scene: Project = { width: 16, height: 8, fps: 10, duration: 10, layers: [] }

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-compare-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('compares both timelines, merges adjacent changes and retains the first worst frame', async t => {
  const dir = await workspace(t)
  const heatmap = join(dir, 'review', 'changes.png')
  const before: Project = { ...scene, layers: [
    { id: 'old', type: 'rect', x: 1, y: 2, width: 1, height: 1, fill: 'red', start: 1, duration: 2 },
  ] }
  const after: Project = { ...scene, layers: [
    { id: 'next', type: 'rect', width: 1, height: 1, fill: 'red', start: 3, duration: 1 },
    { id: 'container', type: 'group', x: 6, y: 3, start: 5, duration: 4, children: [
      { id: 'label', type: 'rect', x: 2, width: 4, height: 2, fill: 'white', start: 1 },
    ] },
  ] }
  const result = await compare(before, dir, after, dir, { heatmap })
  assert.deepEqual(result, {
    framesCompared: 10, threshold: 0, changedFrames: 6, firstChangedFrame: 1,
    spans: [{ start: 1, end: 4 }, { start: 6, end: 9 }], worstFrame: 6,
    maxChangedPixels: 8, maxChangedRatio: 8 / 128, bounds: { x: 8, y: 3, width: 4, height: 2 },
    affectedIds: ['container', 'label'], heatmap,
  })
  const image = await loadImage(heatmap)
  assert.deepEqual([image.width, image.height], [48, 8])
  const ctx = createCanvas(48, 8).getContext('2d')
  ctx.drawImage(image, 0, 0)
  const pixel = (x: number) => [...ctx.getImageData(x, 3, 1, 1).data]
  assert.deepEqual(pixel(8), [0, 0, 0, 255])
  assert.deepEqual(pixel(24), [255, 255, 255, 255])
  assert.deepEqual(pixel(40), [255, 32, 96, 255])
  assert.deepEqual(pixel(39), [0, 0, 0, 255])
})

test('limits candidate ids to bounds containing changed pixels from either side', async () => {
  const box = { type: 'rect', fill: '#fff', width: 1, height: 1, y: 7 } as const
  const middle = { ...box, id: 'middle', x: 8 }
  const result = await compare({ ...scene, layers: [middle, { ...box, id: 'old' }] }, '.',
    { ...scene, layers: [middle, { ...box, id: 'new', x: 15 }] }, '.', { frame: 7 })
  assert.deepEqual(result.bounds, { x: 0, y: 7, width: 16, height: 1 })
  assert.deepEqual(result.affectedIds, ['old', 'new'])
  assert.equal(result.framesCompared, 1)
  assert.deepEqual(result.spans, [{ start: 7, end: 8 }])
})

test('uses strict per-channel RGBA thresholds and writes nothing by default', async t => {
  const dir = await workspace(t)
  const after = { ...scene, background: '#080808', audio: [{ src: 'ignored.wav' }] }
  const same = await compare(scene, dir, after, dir, { threshold: 8 })
  assert.equal(same.changedFrames, 0)
  assert.equal(same.firstChangedFrame, null)
  assert.equal(same.worstFrame, null)
  assert.equal(same.bounds, null)
  assert.deepEqual(same.spans, [])
  assert.equal((await compare(scene, dir, after, dir, { threshold: 7 })).maxChangedRatio, 1)
  assert.equal((await compare(scene, dir, { ...scene, background: '#000000f7' }, dir)).changedFrames, 10)
  assert.deepEqual(await readdir(dir), [])
})

test('measures straight RGBA through mixed opaque and translucent changes on one row', async () => {
  const picture = (changed: boolean): Project => {
    const dot = { type: 'rect', width: 1, height: 1, y: 3 } as const
    return { ...scene, background: '#00000000', layers: [
      { ...dot, id: 'first', x: 0, fill: changed ? '#090000' : '#000000' },
      // Red changes by 8 in premultiplied bytes and 32 in the exported image.
      { ...dot, id: 'faint', x: 4, fill: changed ? '#20000040' : '#00000040' },
      { ...dot, id: 'pass', x: 8, fill: changed ? '#000008' : '#000000' },
      { ...dot, id: 'last', x: 15, fill: changed ? '#000900' : '#000000' },
      { ...dot, id: 'alpha', x: 5, y: 7, fill: changed ? '#00000019' : '#00000010' },
    ] }
  }
  const result = await compare(picture(false), '.', picture(true), '.', { threshold: 8 })
  assert.equal(result.maxChangedPixels, 4)
  assert.deepEqual(result.bounds, { x: 0, y: 3, width: 16, height: 5 })
  assert.deepEqual(result.affectedIds, ['first', 'faint', 'last', 'alpha'])
})

test('skipped rows leave no highlights or affected ids from earlier frames', async t => {
  const dir = await workspace(t)
  const heatmap = join(dir, 'worst.png')
  const dot = { type: 'rect', width: 1, height: 1, fill: 'red' } as const
  const middle = { ...dot, id: 'middle', x: 8, y: 4 }
  const before = { ...scene, layers: [middle] }
  const after = { ...scene, layers: [
    middle, { ...middle, id: 'early', fill: 'blue', duration: 1 },
    { ...dot, id: 'top', start: 2 }, { ...dot, id: 'bottom', start: 2, x: 15, y: 7 },
  ] }
  const result = await compare(before, dir, after, dir, { heatmap })
  assert.equal(result.worstFrame, 2)
  assert.deepEqual(result.affectedIds, ['top', 'bottom'])
  const ctx = createCanvas(48, 8).getContext('2d')
  ctx.drawImage(await loadImage(heatmap), 0, 0)
  const [r, g, b] = ctx.getImageData(40, 4, 1, 1).data
  assert.equal(r, g)
  assert.equal(g, b)
})

test('resolves identical asset names independently and protects inputs and hard links', async t => {
  const dir = await workspace(t)
  const other = join(dir, 'after')
  await mkdir(other)
  const project: Project = { ...scene, layers: [{ id: 'art', type: 'image', src: 'art.png' }] }
  const ctx = createCanvas(16, 8).getContext('2d')
  await writeFile(join(dir, 'art.png'), await ctx.canvas.encode('png'))
  ctx.fillStyle = '#fff'
  ctx.fillRect(6, 3, 1, 1)
  const file = join(other, 'art.png')
  const bytes = await ctx.canvas.encode('png')
  await writeFile(file, bytes)
  const result = await compare(project, dir, project, other)
  assert.equal(result.changedFrames, 10)
  assert.deepEqual(result.bounds, { x: 6, y: 3, width: 1, height: 1 })
  const alias = join(dir, 'alias.png')
  await link(file, alias)
  for (const heatmap of [file, alias, join(dir, 'art.png')]) {
    await assert.rejects(compare(project, dir, project, other, { heatmap }), /overwrite/)
  }
  assert.deepEqual(await readFile(file), bytes)
})

test('compares moving footage in presentation order and seeks to a single frame', async t => {
  const dir = await workspace(t)
  const bytes = Buffer.alloc(16 * 8 * 3)
  bytes.fill(255, 128, 256)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '16x8',
    '-r', '10', '-i', 'pipe:0', '-c:v', 'ffv1', join(dir, 'clip.mkv')], { input: bytes })
  const after: Project = { ...scene, layers: [
    { type: 'video', id: 'clip', src: 'clip.mkv', start: 4, duration: 3 },
  ] }
  const result = await compare(scene, dir, after, dir)
  assert.deepEqual(result.spans, [{ start: 5, end: 6 }])
  assert.deepEqual(result.affectedIds, ['clip'])
  assert.equal((await compare(scene, dir, after, dir, { frame: 5 })).maxChangedRatio, 1)
  assert.equal((await compare(after, dir, after, dir)).changedFrames, 0)
})

test('rejects mismatched timelines, invalid options and missing pictures', async () => {
  for (const change of [{ width: 1 }, { height: 1 }, { fps: 1 }, { duration: 1 }]) {
    await assert.rejects(compare(scene, '.', { ...scene, ...change }, '.'), /same width/)
  }
  for (const threshold of [-1, 256, 0.5, NaN]) {
    await assert.rejects(compare(scene, '.', scene, '.', { threshold }), /threshold/)
  }
  for (const frame of [-1, 10, 1.5]) await assert.rejects(compare(scene, '.', scene, '.', { frame }), /Frame/)
  await assert.rejects(compare(scene, '.', scene, '.', { heatmap: 'bad.jpg' }), /png/)
  await assert.rejects(compare(scene, '.', { ...scene, layers: [
    { type: 'image', id: 'broken', src: 'missing.png' },
  ] }, '.'), /missing.png/)
})
