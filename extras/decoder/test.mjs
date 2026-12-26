import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const { create } = createRequire(import.meta.url)('./build/Release/vanta_decoder.node')
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', ...args], { windowsHide: true })
const base = 'tpad=stop_mode=clone:stop=-1,fps=12:start_time=0:round=up'
const filters = base + ",scale='min(iw,47)':'min(ih,29)':flags=lanczos"

async function footage(t) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta decoder-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'source clip.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=96x64:r=24:d=1', '-c:v', 'libx264', '-g', '7', file)
  return file
}

test('the addon reproduces FFmpeg RGBA rows, including odd widths and held frames', async t => {
  const file = await footage(t)
  const expected = ffmpeg('-ss', '0.375', '-noaccurate_seek', '-i', file, '-filter_threads', '2',
    '-vf', filters, '-frames:v', '12', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1')
  const reader = create(file, '0.375', filters)
  t.after(() => reader.close())
  const stride = 47 * 29 * 4
  const bytes = new Uint8ClampedArray(stride + 2).fill(123)
  for (let i = 0; i < 12; ++i) {
    assert.deepEqual(await reader.read(), [47, 29])
    const frame = bytes.subarray(1, -1)
    reader.copy(frame)
    assert.ok(expected.subarray(i * stride, (i + 1) * stride).equals(Buffer.from(frame)), 'sample ' + i)
    assert.equal(bytes[0], 123)
    assert.equal(bytes.at(-1), 123)
  }
  reader.close()
})

test('the reader rejects misuse and closes deterministically', async t => {
  const file = await footage(t)
  assert.throws(() => create(file, 0, filters), TypeError)
  assert.throws(() => create('https://example.invalid/a.mp4', '0', filters), TypeError)
  assert.throws(() => create('file:' + file, '0', filters), TypeError)
  for (const invalid of [base + ',hflip', base + ',scale=99999:99999', base.replace('fps=12', 'fps=0'),
    base + ",trim=end_frame=3,select='eq(n,0)'", filters.replace('iw,47', 'iw,iw')]) {
    assert.throws(() => create(file, '0', invalid), TypeError)
  }
  const reader = create(file, '0', filters)
  assert.throws(() => reader.read.call({}), /Invalid/)
  assert.throws(() => reader.copy(new Uint8ClampedArray(47 * 29 * 4)), TypeError)
  const pending = reader.read()
  assert.throws(() => reader.close(), /busy/)
  assert.throws(() => reader.read(), /busy/)
  assert.deepEqual(await pending, [47, 29])
  assert.throws(() => reader.copy(new Uint8ClampedArray(8)), TypeError)
  assert.throws(() => reader.copy(new Uint8Array(47 * 29 * 4)), TypeError)
  reader.close()
  reader.close()
  assert.throws(() => reader.read(), /Cannot read/)
})

test('invalid and oversize video headers decline without returning pixels', async t => {
  const file = await footage(t)
  const bytes = await readFile(file)
  const sample = bytes.lastIndexOf('avc1')
  assert.ok(sample > 0)
  assert.equal(bytes.readUInt16BE(sample + 28), 96)
  bytes.writeUInt16BE(8192, sample + 28)
  bytes.writeUInt16BE(8192, sample + 30)
  for (const input of [bytes, bytes.subarray(0, 24)]) {
    await writeFile(file, input)
    const reader = create(file, '0', filters)
    assert.equal(await reader.read(), undefined)
    reader.close()
  }
})
