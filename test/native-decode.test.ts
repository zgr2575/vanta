import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { videoStream } from '../src/media.js'
import { decodedFrames, openNativeVideo } from '../src/native-decode.js'
import { nativeBinding } from '../src/native.js'
import type { Picture, Project } from '../src/types.js'

const skip = !nativeBinding('decoder') && 'Build the optional decoder first'
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', ...args], { windowsHide: true })

async function setup(t: TestContext) {
  const previous = process.env.VANTA_NATIVE_DECODE
  const dir = await mkdtemp(join(tmpdir(), 'vanta decode-'))
  t.after(() => {
    if (previous === undefined) delete process.env.VANTA_NATIVE_DECODE
    else process.env.VANTA_NATIVE_DECODE = previous
    return rm(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'clip.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=162x94:r=30000/1001:d=1', '-f', 'lavfi', '-i', 'sine=d=1',
    '-c:v', 'libx264', '-g', '11', '-colorspace', 'bt709', '-c:a', 'aac', file)
  const spawner = ChildProcess.prototype as ChildProcess & { spawn(options: { file: string }): void }
  const spy = t.mock.method(spawner, 'spawn')
  const launches = () => spy.mock.calls.filter(call => call.arguments[0].file === 'ffmpeg').length
  return { dir, file, launches }
}

async function samples(dir: string, clip: Picture, fps: number, selected?: number[]) {
  const project: Project = { width: 83, height: 57, fps, duration: 32, layers: [clip] }
  const results = []
  for await (const frames of videoStream(project, dir, 0, 32, selected)) {
    const frame = frames.get(clip.id)
    assert.ok(frame && 'getContext' in frame)
    results.push({ width: frame.width, height: frame.height, pixels: Buffer.from(frame.data()) })
  }
  return results
}

const clip: Picture = { id: 'clip', src: 'clip.mp4', type: 'video', trim: 0.125 }

test('read-ahead stays one frame ahead and waits for a busy reader before closing', async t => {
  let finish!: () => void
  const reader = {
    copy: t.mock.fn(),
    read: t.mock.fn(() => new Promise<[number, number]>(resolve => { finish = () => resolve([1, 1]) })),
    close: t.mock.fn(),
  }
  const frames = decodedFrames(reader, clip.src, [1, 1], 5)
  await frames.next()
  assert.equal(reader.read.mock.callCount(), 1)
  finish()
  await frames.next()
  assert.equal(reader.copy.mock.callCount(), 2)
  assert.equal(reader.read.mock.callCount(), 2)
  const closing = frames.return(undefined)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reader.close.mock.callCount(), 0)
  finish()
  await closing
  assert.equal(reader.read.mock.callCount(), 2)
  assert.equal(reader.close.mock.callCount(), 1)
})

test('stills and sparse selections only read the requested samples', async t => {
  for (const offsets of [undefined, [0, 500]]) {
    const reader = {
      copy: t.mock.fn(),
      read: t.mock.fn(async (): Promise<[number, number]> => [1, 1]),
      close: t.mock.fn(),
    }
    const frames = decodedFrames(reader, clip.src, [1, 1], offsets ? 501 : 1, offsets)
    await frames.next()
    assert.equal(reader.read.mock.callCount(), 0)
    if (offsets) await frames.next()
    assert.ok((await frames.next()).done)
    assert.equal(reader.read.mock.callCount(), offsets ? 1 : 0)
    assert.equal(reader.close.mock.callCount(), 1)
  }
})

test('a prefetched failure surfaces on demand and preserves an earlier consumer error', async t => {
  const failure = new Error('read failed')
  const cancelled = new Error('render failed')
  for (const cancel of [false, true]) {
    const reader = { copy: t.mock.fn(), read: async () => { throw failure }, close: t.mock.fn() }
    const frames = decodedFrames(reader, clip.src, [1, 1], 3)
    await frames.next()
    await new Promise(resolve => setImmediate(resolve))
    if (cancel) await assert.rejects(frames.throw(cancelled), error => error === cancelled)
    else await assert.rejects(frames.next(), error => error === failure)
    assert.equal(reader.close.mock.callCount(), 1)
    assert.equal(reader.copy.mock.callCount(), 1)
  }
})

test('an empty native read after the first frame cannot repeat stale pixels', async t => {
  const reader = { copy: t.mock.fn(), read: async () => undefined, close: t.mock.fn() }
  const frames = decodedFrames(reader, clip.src, [1, 1], 2)
  await frames.next()
  await assert.rejects(frames.next(), /sample 1 in clip\.mp4/)
  assert.equal(reader.copy.mock.callCount(), 1)
  assert.equal(reader.close.mock.callCount(), 1)
})

test('decoding is opt-in and missing binaries use the CLI', async t => {
  const { dir, file, launches } = await setup(t)
  delete process.env.VANTA_NATIVE_DECODE
  assert.equal(await openNativeVideo(file, 0, 1, 12, ''), undefined)
  const expected = await samples(dir, clip, 12, [1])
  assert.equal(launches(), 1)
  process.env.VANTA_NATIVE_DECODE = '1'
  assert.deepEqual(await samples(dir, clip, 12, [1]), expected)
  assert.equal(launches(), skip ? 2 : 1)
})

test('setup, first read and first copy failures release the reader before CLI fallback', { skip }, async t => {
  const { dir, launches } = await setup(t)
  const addon = nativeBinding<{ create(): unknown }>('decoder')!
  process.env.VANTA_NATIVE_DECODE = '0'
  const expected = await samples(dir, clip, 12, [0])
  process.env.VANTA_NATIVE_DECODE = '1'
  let failAt = ''
  const close = t.mock.fn()
  t.mock.method(addon, 'create', () => {
    if (failAt === 'setup') throw new Error('setup failed')
    return {
      async read() {
        if (failAt === 'read') throw new Error('read failed')
        return [1, 1]
      },
      copy() { throw new Error('copy failed') },
      close,
    }
  })
  for (failAt of ['setup', 'read', 'copy']) {
    const before = launches()
    assert.deepEqual(await samples(dir, clip, 12, [0]), expected)
    assert.equal(launches(), before + 1)
  }
  assert.equal(close.mock.callCount(), 2)
})

test('in-process B-frame, Lanczos, sparse and held samples match the CLI exactly', { skip }, async t => {
  const { dir, launches } = await setup(t)
  for (const [picture, fps, selected] of [
    [clip, 23.976, undefined],
    [{ ...clip, fit: 'contain', decodeSize: 'display' }, 24, undefined],
    [{ ...clip, fit: 'cover', decodeSize: 'display' }, 12, [2, 3, 5, 8, 11, 22]],
    [{ ...clip, fit: 'stretch', decodeSize: 'display' }, 30, [8, 13, 14, 29]],
    [clip, 12, [24, 31]],
  ] as const) {
    const offsets = selected?.slice()
    process.env.VANTA_NATIVE_DECODE = '0'
    const expected = await samples(dir, picture, fps, offsets)
    const before = launches()
    process.env.VANTA_NATIVE_DECODE = '1'
    const actual = await samples(dir, picture, fps, offsets)
    assert.equal(launches(), before, 'eligible video unexpectedly launched FFmpeg')
    assert.deepEqual(actual, expected)
  }
})

test('independent readers preserve parallel trims and release on an early return', { skip }, async t => {
  const { dir, launches } = await setup(t)
  process.env.VANTA_NATIVE_DECODE = '1'
  const stream = videoStream({
    width: 162, height: 94, fps: 30, duration: 18,
    layers: [clip, { ...clip, id: 'later', trim: 0.4 }],
  }, dir, 0, 18)
  try {
    const item = await stream.next()
    assert.ok(!item.done)
    const first = item.value.get('clip')
    const later = item.value.get('later')
    assert.ok(first && 'getContext' in first && later && 'getContext' in later)
    assert.ok(!first.data().equals(later.data()))
    assert.equal(launches(), 0)
  } finally {
    await stream.return(undefined)
  }
})

test('rotation and alpha fall back before yielding, preserving orientation and opacity', { skip }, async t => {
  const { dir, file, launches } = await setup(t)
  ffmpeg('-display_rotation', '90', '-i', file, '-c', 'copy', join(dir, 'rotated.mp4'))
  ffmpeg('-f', 'lavfi', '-i', 'color=red@0.5:s=48x32:d=1,format=argb', '-c:v', 'qtrle', join(dir, 'alpha.mov'))
  process.env.VANTA_NATIVE_DECODE = '1'
  const before = launches()
  const [rotated] = await samples(dir, { ...clip, src: 'rotated.mp4' }, 12, [0])
  const [alpha] = await samples(dir, { ...clip, src: 'alpha.mov' }, 12, [0])
  assert.deepEqual([rotated.width, rotated.height], [94, 162])
  assert.ok(Math.abs(alpha.pixels[3] - 128) <= 1)
  assert.equal(launches(), before + 2)
})
