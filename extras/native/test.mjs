import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { difference } = createRequire(import.meta.url)('./build/Release/vanta_compare.node')

test('unaligned inputs, vector tails, reused mask and every channel threshold', () => {
  let seed = 0x314159
  const byte = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24
  for (const width of [1, 7, 15, 16, 17, 31, 32, 47, 65, 97]) {
    const size = 4 * width
    const a = Buffer.alloc(size * 4 + 3, 255).subarray(3)
    const b = Buffer.alloc(size * 4 + 7, 255).subarray(7)
    const guard = Buffer.alloc(size + 2, 99)
    const mask = guard.subarray(1, -1)
    for (let t = 0; t <= 255; t++) {
      const expected = Buffer.alloc(size)
      let count = 0, x = width, y = 4, right = 0, bottom = 0
      for (let i = 0; i < size; i++) {
        const row = Math.floor(i / width)
        const col = i % width
        for (let c = 0; c < 3; c++) {
          const at = i * 4 + c
          a[at] = byte()
          b[at] = row === 1 ? a[at] : byte()
          if (Math.abs(a[at] - b[at]) > t) expected[i] = 1
        }
        if (expected[i]) {
          count++
          x = Math.min(x, col)
          y = Math.min(y, row)
          right = Math.max(right, col + 1)
          bottom = row + 1
        }
      }
      assert.deepEqual(difference(a, b, mask, width, t), count ?
        { count, bounds: { x, y, width: right - x, height: bottom - y } } : null)
      assert.deepEqual(mask, expected)
      assert.equal(guard[0], 99)
      assert.equal(guard.at(-1), 99)
    }
  }
})

test('thresholds on changed translucent pixels defer to Skia, including scalar tails', () => {
  const width = 33
  for (let i = 0; i < width; ++i) {
    const a = Buffer.alloc(width * 4, 255), b = Buffer.from(a)
    const mask = new Uint8Array(width)
    b[4 * i + 3] = 128
    assert.equal(difference(a, b, mask, width, 1), undefined)
    assert.equal(difference(b, a, mask, width, 1), undefined)
    assert.deepEqual(difference(a, b, mask, width, 0), { count: 1, bounds: { x: i, y: 0, width: 1, height: 1 } })
    assert.equal(mask[i], 1)
    assert.equal(difference(b, b, mask, width, 2), null)
  }
})

test('invalid lengths, aliased output, non-byte data and invalid numbers fail before writing', () => {
  const a = new Uint8Array(20).fill(65), b = new Uint8Array(20).fill(15), mask = new Uint8Array(5)
  for (const input of [
    [a, b, mask, 0, 0], [a, b, mask, 3, 0], [a, b, mask, 5, 256],
    [a, b, mask, 5, NaN], [a, b, mask, 5, .25], [a, b.subarray(1), mask, 5, 0],
    [a, b, a.subarray(1, 6), 5, 0], [a, b, b.subarray(0, 5), 5, 0],
    [a, b, new Uint16Array(5), 5, 0], [null, b, mask, 5, 0],
  ]) assert.throws(() => difference(...input), TypeError)
  assert.ok(a.every(n => n === 65) && b.every(n => n === 15))
})
