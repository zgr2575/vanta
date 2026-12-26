import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { sample } = createRequire(import.meta.url)('./build/Release/vanta_motion.node')

test('one call samples multiple clocks, sparse intervals and shared curves', () => {
  const input = Float64Array.of(
    0, 9, 3, 2, 9, 3, 0, 18, 2,
    1, -2, 0, 3, 8, -1, 7, 5, 0,
    0, 0, 24, 4, 64, 0,
    0, 1 / 64, 8 / 64, 27 / 64,
  )
  const guard = new Float64Array(5).fill(99)
  const output = guard.subarray(1, -1)
  for (const [f, a, b, c] of [[0, -2, -2, 0], [2, 3, -2, 8], [3, 8, -2, 27], [8, 5, 8, 64], [1, -2, -2, 1]]) {
    sample(input, output, f, 1)
    assert.deepEqual([...guard], [99, a, b, c, 99])
  }
  const batch = new Float64Array(12)
  sample(input, batch, 1, 4)
  assert.deepEqual([...batch], [-2, 3, 8, 8, -2, -2, -2, 3, 1, 8, 27, 64])
  sample(input, batch, 0, 4, 2)
  assert.deepEqual([...batch], [-2, 3, 8, 8, -2, -2, 3, 8, 0, 8, 64, 64])
  assert.throws(() => sample(input, batch, 0, 4, 0), TypeError)
})

test('rejects shared, aliased, malformed or out-of-range buffers', () => {
  const input = Float64Array.of(0, 3, 2, 0, 1, 0, 4, 5, 0)
  const shared = new Float64Array(new SharedArrayBuffer(input.byteLength))
  shared.set(input)
  const output = new Float64Array(1)
  for (const args of [
    [input, output, -1], [input, output, NaN], [input, output, 1.5], [input, output, 2 ** 32],
    [input, input.subarray(1, 2), 1], [input, new Float32Array(1), 1], [input, output],
    [input, shared.subarray(0, 1), 0], [shared, output, 0], [null, output, 0],
  ]) assert.throws(() => sample(...args, 1), TypeError)
  assert.throws(() => sample(input, output, 0, 0), TypeError)
  assert.throws(() => sample(input, output, 0, 3), RangeError)
  for (const bad of [input.subarray(0, 2), input.subarray(0, 8), input.with(1, 1e30),
    input.with(2, 1e30), input.with(2, 0), input.with(5, 1000)]) {
    assert.throws(() => sample(bad, output, 1, 1), RangeError)
  }
})
