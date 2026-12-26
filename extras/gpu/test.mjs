import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { create } = createRequire(import.meta.url)('./build/Release/vanta_gpu.node')

test('hardware draw respects painter order, odd row pitch, offsets and clear between frames', t => {
  const width = 73, height = 39
  const gpu = create(width, height, 0, 512)
  t.after(() => gpu.close())
  assert.ok(gpu.adapter.length > 0)
  t.diagnostic(gpu.adapter)
  const storage = Buffer.alloc(width * height * 4 + 2, 95)
  const pixels = storage.subarray(1, -1)
  const expected = Buffer.alloc(pixels.length)
  const commands = new Uint32Array(512 * 5 + 1).subarray(1)
  for (let i = 0; i < 512; ++i) {
    const left = i * 17 % width, top = i * 23 % height
    const right = Math.min(width, left + 1 + (i % 13)), bottom = Math.min(height, top + 1 + (i % 11))
    const color = (0xff000000 | Math.imul(i, 0x215d1b)) >>> 0
    commands.set([left, top, right, bottom, color], 5 * i)
    for (let y = top; y < bottom; ++y) {
      for (let x = left; x < right; ++x) expected.writeUInt32LE(color, (width * y + x) * 4)
    }
  }
  gpu.draw(commands, 512, pixels)
  assert.deepEqual(pixels, expected)
  gpu.draw(commands, 0, pixels)
  assert.ok(pixels.every(v => v === 0))
  assert.equal(storage[0], 95)
  assert.equal(storage.at(-1), 95)
})

test('invalid dimensions, counts and output buffers fail before writing', t => {
  for (const args of [[0, 1, 0, 1], [1, 1.5, 0, 1], [16385, 1, 0, 1], [NaN, 1, 0, 1],
    [1, 1, -1, 1], [1, 1, 0, 0], [1, 1, 0, 65537]]) assert.throws(() => create(...args), TypeError)
  const gpu = create(2, 1, 0xffbd5608, 1)
  t.after(() => gpu.close())
  const box = new Uint32Array(5)
  const dst = Buffer.alloc(8, 103)
  for (const args of [[box, -1, dst], [box, 0.5, dst], [box, 1, dst.subarray(1)],
    [box, 1, new Uint16Array(8)], [new Float32Array(5), 1, dst], [box.subarray(1), 1, dst],
    [new Uint32Array(10), 2, dst], [null, 1, dst]]) assert.throws(() => gpu.draw(...args), TypeError)
  assert.throws(() => gpu.draw.call({}, box, 1, dst), TypeError)
  assert.throws(() => gpu.close.call({}), TypeError)
  assert.ok(dst.every(v => v === 103))
  gpu.draw(box, 0, dst)
  assert.deepEqual([...dst], [8, 86, 189, 255, 8, 86, 189, 255])
  gpu.close()
  assert.throws(() => gpu.draw(box, 1, dst), /open GPU compositor/)
})

test('shared command and pixel buffers are rejected before either transfer', t => {
  const gpu = create(2, 1, 0xffbd5608, 1)
  t.after(() => gpu.close())
  const box = new Uint32Array([0, 0, 2, 1, 0xff43707b])
  const sharedBox = new Uint32Array(new SharedArrayBuffer(box.byteLength))
  sharedBox.set(box)
  const dst = Buffer.alloc(8, 103)
  const sharedDst = Buffer.from(new SharedArrayBuffer(8)).fill(41)
  assert.throws(() => gpu.draw(sharedBox, 1, dst), /unshared/)
  assert.throws(() => gpu.draw(box, 1, sharedDst), /unshared/)
  assert.throws(() => gpu.draw(box, 0, sharedDst), /unshared/)
  assert.ok(dst.every(v => v === 103))
  assert.ok(sharedDst.every(v => v === 41))
})
