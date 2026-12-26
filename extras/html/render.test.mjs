import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { renderHtml } from './render.mjs'

test('invalid settings fail before starting a browser', async () => {
  const options = { input: 'demo.html', output: 'demo.mp4', frames: 1 }
  for (const [patch, reason] of [
    [{ frames: 1.5 }, /frame count/],
    [{ fps: 0 }, /fps/],
    [{ height: 71 }, /even/],
    [{ output: 'demo.html' }, /mp4/],
  ]) {
    await assert.rejects(renderHtml({ ...options, ...patch }), reason)
  }
})

test('samples local CSS and an async hook at frame / fps, preserves output on failure', async t => {
  const out = join(import.meta.dirname, 'out')
  await mkdir(out, { recursive: true })
  const dir = await mkdtemp(join(out, 'test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = join(dir, 'two panels.html')
  const output = join(dir, 'panels.mp4')
  const options = { input, output, frames: 4, fps: 40, width: 64, height: 32 }
  await writeFile(input, `
    <!doctype html><link rel="stylesheet" href="panels.css">
    <main></main><aside></aside>
    <script>
      window.renderFrame = async (frame, fps) => {
        await new Promise(resolve => setTimeout(resolve, 40))
        document.querySelector('aside').style.opacity = 1 - frame * 10 / fps
      }
    </script>`)
  await writeFile(join(dir, 'panels.css'), `
    body { background: black; display: flex; margin: 0 }
    main, aside { background: white; width: 50vw; height: 100vh }
    main { animation: fade 100ms linear }
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }`)

  assert.deepEqual(await renderHtml(options), { id: 'panels', type: 'video', src: output, duration: 4 })
  const info = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'stream=codec_name,pix_fmt,width,height,avg_frame_rate,nb_frames',
    '-of', 'json', output,
  ])
  assert.deepEqual(JSON.parse(info).streams, [{
    codec_name: 'h264', width: 64, height: 32, pix_fmt: 'yuv420p', avg_frame_rate: '40/1', nb_frames: '4',
  }])
  const pixels = execFileSync('ffmpeg', [
    '-v', 'error', '-i', output, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ])
  assert.equal(pixels.length, 4 * 64 * 32)
  for (let frame = 0; frame < 4; frame++) {
    const row = (frame * 32 + 16) * 64
    for (const [x, expected] of [[16, frame * 255 / 4], [48, (4 - frame) * 255 / 4]]) {
      const actual = pixels[row + x]
      assert.ok(Math.abs(actual - expected) < 5, `frame ${frame}, x=${x}: expected ${expected}, got ${actual}`)
    }
  }

  const original = await readFile(output)
  await writeFile(input, '<script>window.renderFrame = n => { if (n) throw Error("hook stopped") }</script>')
  await assert.rejects(renderHtml(options), /hook stopped/)
  assert.deepEqual(await readFile(output), original)
  assert.equal((await readdir(dir)).some(name => name.startsWith('.vanta-html-')), false)
})
