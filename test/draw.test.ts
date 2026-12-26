import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas, type Canvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import type { Layer, Project } from '../src/types.js'

function project(...layers: Layer[]): Project {
  return { width: 160, height: 120, fps: 30, duration: 30, layers }
}

function pixel(canvas: Canvas, x: number, y: number) {
  return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data]
}

test('the same frame has the same pixels after a seek, including group timing and clips', async () => {
  const { draw } = await prepare(project({
    id: 'mask', type: 'group', start: 2, duration: 4, x: 10, y: 20, width: 20, height: 12, clip: true,
    children: [{
      id: 'slide', type: 'rect', start: 1, fill: 'red', x: { keyframes: [[0, 0], [2, 10]] },
    }],
  }), '.')
  assert.deepEqual(draw(2, undefined, true).bounds.map(item => item.id), ['mask'])
  const { canvas, bounds } = draw(4, undefined, true)
  assert.equal(bounds[1].x, 15)
  assert.equal(bounds[1].y, 20)
  assert.deepEqual(pixel(canvas, 14, 22), [0, 0, 0, 255])
  assert.deepEqual(pixel(canvas, 15, 22), [255, 0, 0, 255])
  assert.deepEqual(pixel(canvas, 31, 22), [0, 0, 0, 255])
  const first = Buffer.from(canvas.data())
  assert.equal(draw(6, undefined, true).bounds.length, 0)
  assert.deepEqual(draw(4).canvas.data(), first)
})

test('inspection composes transforms and opacity and accounts for clipped groups', async () => {
  const { draw } = await prepare(project({
    id: 'card', type: 'group', x: 10, y: 10, width: 80, height: 60, opacity: 0.5, clip: true,
    children: [
      { id: 'ring', type: 'ellipse', x: 20, y: 20, width: 20, height: 10, scale: 2, rotation: 90, opacity: 0.5, fill: '#fff' },
      { id: 'gone', type: 'rect', x: 100, width: 10, height: 10, fill: '#fff' },
    ],
  }), '.')
  const { bounds, issues } = draw(0, undefined, true)
  const { x, y, width, height, opacity } = bounds[1]
  assert.deepEqual([x, y, width, height].map(Math.round), [30, 15, 20, 40])
  assert.equal(opacity, 0.25)
  assert.deepEqual(issues.map(issue => [issue.code, issue.id]), [['offscreen', 'gone']])
})

test('a translucent group composites its children before fading them', async () => {
  const { draw } = await prepare(project({
    id: 'fade', type: 'group', x: 10, y: 10, width: 30, height: 30, opacity: 0.5,
    children: [
      { id: 'back', type: 'rect', fill: 'red' },
      { id: 'front', type: 'rect', fill: 'blue', width: 15 },
    ],
  }), '.')
  const { canvas } = draw(0)
  const [red, , blue] = pixel(canvas, 15, 15)
  assert.equal(red, 0)
  assert.ok(Math.abs(blue - 128) <= 1)
  assert.equal(pixel(canvas, 30, 15)[0], blue)
  assert.deepEqual(pixel(canvas, 5, 5), [0, 0, 0, 255])
})

test('text warnings use measured lines and the painted background', async () => {
  const { draw } = await prepare(project(
    { type: 'rect', id: 'paper', fill: '#fff' },
    { type: 'text', id: 'label', text: 'A long line', width: 20, fontSize: 20, color: '#eee' },
    { type: 'text', id: 'lines', text: 'A\nB', y: 40, fontSize: 20, lineHeight: 24, height: 30, color: '#111' },
  ), '.')
  const { issues } = draw(4, undefined, true)
  assert.deepEqual(issues.map(issue => [issue.code, issue.id, issue.frame]), [
    ['text-overflow', 'label', 4], ['low-contrast', 'label', 4], ['text-overflow', 'lines', 4],
  ])
})

test('wrapping preserves graphemes and keeps explicit line breaks', async () => {
  const { draw } = await prepare(project({
    type: 'text', id: 'words', text: 'W\u0301W\nث', width: 1, fontSize: 20, lineHeight: 24, wrap: true,
  }), '.')
  assert.equal(draw(0, undefined, true).bounds[0].height, 72)
})

test('a natural-width title that crosses a frame edge reports clipping', async () => {
  const { draw } = await prepare(project({ type: 'text', id: 'title', text: 'Movie', x: 150 }), '.')
  assert.deepEqual(draw(0, undefined, true).issues.map(issue => issue.code), ['text-overflow'])
  assert.throws(() => draw(30), RangeError)
})

test('invalid paint reports the nested JSON property instead of inheriting another color', async () => {
  const { issues } = await prepare(project({
    id: 'container', type: 'group', children: [{
      id: 'square', type: 'rect', fill: '#000', stroke: '#typo',
    }],
  }), '.')
  assert.deepEqual(issues.map(issue => [issue.code, issue.path]), [['invalid-color', '/layers/0/children/0/stroke']])
})

test('images are loaded once and use the same fit rules as video frames', async t => {
  const src = createCanvas(80, 40)
  const ctx = src.getContext('2d')
  ctx.fillStyle = 'red'
  ctx.fillRect(0, 0, 80, 40)
  ctx.fillStyle = 'blue'
  ctx.fillRect(20, 0, 40, 40)
  const name = `vanta-${randomUUID()}.png`
  const file = join(tmpdir(), name)
  await writeFile(file, src.toBuffer('image/png'))
  t.after(() => unlink(file))
  const { draw } = await prepare(project(
    { type: 'image', id: 'left', src: name, width: 80, height: 80, fit: 'contain' },
    { type: 'video', id: 'right', src: 'clip.mp4', x: 80, width: 80, height: 80 },
  ), tmpdir())
  assert.throws(() => draw(0), /right/)
  const { canvas } = draw(1, new Map([['right', src]]))
  assert.deepEqual(pixel(canvas, 8, 10), [0, 0, 0, 255])
  assert.deepEqual(pixel(canvas, 8, 30), [255, 0, 0, 255])
  assert.deepEqual(pixel(canvas, 88, 10), [0, 0, 255, 255])
})

test('resource errors allow inspection but stop exports', async () => {
  const scene = project({ type: 'image', id: 'missing', src: 'does-not-exist.png' })
  scene.fonts = [{ family: 'Missing', src: 'does-not-exist.ttf' }]
  const { draw } = await prepare(scene, '.')
  assert.deepEqual(draw(0, undefined, true).issues.map(issue => issue.code), ['font-load', 'image-load'])
  assert.throws(() => draw(0), /Cannot load font/)
})
