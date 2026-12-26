import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { renderRange } from '../src/export.js'
import { videoFrames } from '../src/media.js'
import type { Project } from '../src/types.js'

const scene: Project = {
  width: 64, height: 32, duration: 8, fps: 12, background: 'transparent',
  layers: [{
    id: 'bar', type: 'rect', width: 32, fill: '#fc3010',
    opacity: { ease: 'step', keyframes: [[0, 0.5], [5, 1]] },
  }],
}

for (const ext of ['webm', 'mov']) {
  test(`${ext} preserves straight color, alpha and sound across held frames`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'vanta formats-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const src = `overlay.${ext}`
    const file = join(dir, src)
    const webm = ext === 'webm'
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=700:d=1', join(dir, 'test.wav')])
    await renderRange({ ...scene, audio: [{ src: 'test.wav' }] }, dir, file, { workers: webm ? 2 : 1 })
    const { streams } = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_name,profile,avg_frame_rate,sample_rate', '-of', 'json', file,
    ], { encoding: 'utf8' }))
    assert.equal(streams[0].codec_name, webm ? 'vp9' : 'prores')
    if (!webm) assert.equal(streams[0].profile, '4444')
    assert.equal(streams[0].avg_frame_rate, '12/1')
    assert.equal(streams[1].codec_name, webm ? 'opus' : 'pcm_s24le')
    assert.equal(streams[1].sample_rate, '48000')

    const pixels = execFileSync('ffmpeg', [
      '-v', 'error', ...(webm ? ['-c:v', 'libvpx-vp9'] : []), '-i', file,
      '-map', '0:v:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ])
    const bytes = scene.width * scene.height * 4
    assert.equal(pixels.length, scene.duration * bytes)
    for (let frame = 0; frame < scene.duration; frame++) {
      const bar = bytes * frame + (16 * scene.width + 16) * 4
      // Premultiplied RGB would incorrectly give about 126 at half opacity.
      assert.ok(pixels[bar] > 230)
      assert.ok(Math.abs(pixels[bar + 3] - (frame < 5 ? 128 : 255)) < 5)
      assert.ok(pixels[bar + 32 * 4 + 3] < 5)
    }

    const imported = await videoFrames({ ...scene, layers: [{ type: 'video', id: 'clip', src }] }, dir, 1)
    const clip = imported.get('clip')
    assert.ok(clip && 'getContext' in clip)
    const ctx = clip.getContext('2d')
    assert.ok(Math.abs(ctx.getImageData(16, 16, 1, 1).data[3] - 128) < 5)
    assert.ok(ctx.getImageData(48, 16, 1, 1).data[3] < 5)
  })
}

test('reject incompatible format settings before opening the encoder', async () => {
  await assert.rejects(renderRange(scene, '.', 'overlay.mov', { crf: 15 }), /CRF/)
  await assert.rejects(renderRange(scene, '.', 'overlay.webm', { preset: 'slow' }), /preset/)
  await assert.rejects(renderRange(scene, '.', 'overlay.avi'), /output path/)
})
