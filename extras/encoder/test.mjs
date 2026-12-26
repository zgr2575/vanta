import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const enc = createRequire(import.meta.url)('./build/Release/vanta_encoder.node')
const make = (file, quality = 'high', fps = 30) =>
  enc.open(file, 318, 180, fps, quality, 'libx264', 'veryfast', 0)

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vanta direct mp4 '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'native output.mp4')
}

test('padded rows, reused input and holds give ordered MP4 frames at fractional rates', t => {
  const output = workspace(t)
  const handle = make(output, 'high', 30000 / 1001)
  const bytes = Buffer.alloc(318 * 180 * 4)
  // Overwrite the input immediately after each write to catch a lifetime error.
  const sequence = []
  for (let i = 0; i < 10; ++i) {
    const value = i * 25, repeat = i === 2 ? 11 : 1
    enc.write(handle, bytes.fill(value), repeat)
    bytes.fill(255)
    sequence.push(...Array(repeat).fill(value))
  }
  enc.finish(handle)
  enc.abort(handle)
  assert.throws(() => enc.write(handle, bytes, 1), /closed/)
  const { streams: [stream] } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_streams', '-of', 'json', output,
  ]))
  assert.equal(stream.codec_name, 'h264')
  assert.equal(stream.color_space, 'bt709')
  assert.equal(stream.avg_frame_rate, '30000/1001')
  assert.equal(+stream.nb_frames, sequence.length)
  const decoded = execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-vf', 'crop=2:2:2:2', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'])
  assert.equal(decoded.length, sequence.length * 4)
  for (const [i, v] of sequence.entries()) assert.ok(Math.abs(decoded[4 * i] - v) <= 2)
})

test('invalid dimensions, foreign handles, truncated inputs and empty exports fail cleanly', t => {
  const output = workspace(t)
  assert.throws(() => enc.open(output, 319, 180, 30, 'high', 'libx264', 'veryfast', 18))
  assert.throws(() => enc.open(output, 318, 180, NaN, 'high', 'libx264', 'veryfast', 18))
  assert.throws(() => enc.finish({}), /handle/)
  const handle = make(output)
  assert.throws(() => enc.write(handle, Buffer.alloc(1), 1), /RGBA/)
  assert.throws(() => enc.write(handle, Buffer.alloc(318 * 180 * 4), 0))
  assert.throws(() => enc.finish(handle), /Empty/)
  assert.throws(() => enc.finish(handle), /closed/)
  enc.abort(handle)
})
