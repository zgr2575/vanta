import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test, { type TestContext } from 'node:test'
import { nativeBinding } from '../src/native.js'

const addon = nativeBinding('encoder')
const skip = addon ? false : 'Build the FFmpeg addon with npm run build:encoder'
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))
const geometry = { width: 322, height: 186, fps: 30, duration: 85 }
const scene = { ...geometry, background: '#14101b', layers: [
  { type: 'rect', id: 'lead', width: 58, height: 38, radius: 12, y: 15,
    fill: '#a47eff', x: { keyframes: [[0, 0], [16, 86], [74, 86], [84, 264]] } },
  { type: 'ellipse', id: 'cut', start: 75, duration: 6, width: 120, height: 120, fill: '#f94836' },
] }

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta encoder '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'project.json'), JSON.stringify(scene))
  function run(output: string, ...args: string[]) {
    return JSON.parse(execFileSync(process.execPath, [cli, 'render', 'project.json', '-o', output, ...args], {
      encoding: 'utf8', windowsHide: true, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, VANTA_NATIVE_MOTION: '0', VANTA_GPU: '0', VANTA_NATIVE_DECODE: '0',
        VANTA_NATIVE_ENCODE: args.includes('--native') ? '1' : '0' },
    }))
  }
  function probe(output: string) {
    return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', join(dir, output)]).toString()).streams
  }
  return { run, dir, probe }
}

test('native selection works with or without an installed encoder', async t => {
  const { run, probe } = await workspace(t)
  const result = run('clip.mp4', '--native', '--from', '2', '--to', '12')
  assert.equal(result.native.used.includes('encoder'), !!addon)
  assert.equal(+probe('clip.mp4')[0].nb_frames, 10)
})

test('direct encoder preserves lossless decoded pixels, metadata and holds in all MP4 profiles', { skip }, async t => {
  const { run, probe, dir } = await workspace(t)
  const hash = (file: string) => execFileSync('ffmpeg', [
    '-v', 'error', '-i', join(dir, file), '-map', '0:v', '-f', 'hash', '-',
  ]).toString()
  for (const quality of ['standard', 'high', 'studio']) {
    const args = ['--quality', quality, '--crf', '0', '--from', '2', '--to', '81', '--workers', '2']
    run('pipe.mp4', ...args)
    const result = run('direct.mp4', '--native', ...args)
    assert.deepEqual(result.native.used, ['encoder'])
    const [video] = probe('direct.mp4')
    assert.equal(video.pix_fmt, quality === 'studio' ? 'yuv444p' : 'yuv420p')
    assert.equal(+video.nb_frames, 79)
    if (quality !== 'standard') assert.equal(video.color_space, 'bt709')
    assert.equal(hash('direct.mp4'), hash('pipe.mp4'))
  }
})

test('the native picture is muxed with trimmed audio and failures preserve prior output', { skip }, async t => {
  const { run, dir, probe } = await workspace(t)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=430:d=2', join(dir, 'test.wav')])
  const source = join(dir, 'project.json')
  await writeFile(source, JSON.stringify({ ...scene, audio: [{ src: 'test.wav', start: 4 }] }))
  const result = run('sound.mp4', '--native', '--from', '12', '--to', '57')
  assert.deepEqual(result.native.used, ['encoder'])
  const [v, a] = probe('sound.mp4')
  assert.equal(+v.nb_frames, 45)
  assert.equal(a.codec_name, 'aac')
  assert.ok(Math.abs(+a.duration - 1.5) < .025)
  const path = join(dir, 'sound.mp4')
  const previous = await readFile(path)
  await writeFile(source, JSON.stringify({ ...scene, audio: [{ src: 'never-produced.wav' }] }))
  assert.throws(() => run('sound.mp4', '--native'))
  assert.deepEqual(await readFile(path), previous)
  assert.ok(!(await readdir(dir)).some(file => file.startsWith('.vanta-')))
})

test('native and portable cache entries remain separate', { skip }, async t => {
  const { run } = await workspace(t)
  const args = ['--cache', 'cache', '--chunk', '50']
  assert.equal(run('one.mp4', ...args).segments.rendered, 2)
  assert.equal(run('two.mp4', ...args, '--native').segments.rendered, 2)
  assert.equal(run('three.mp4', ...args, '--native').segments.reused, true)
  assert.equal(run('four.mp4', ...args).segments.reused, true)
})
