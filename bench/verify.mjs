import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

// Sample the first and last frame at quarter size, after the clock stops.
function endpoints(path, { width, height, duration }) {
  const pixels = execFileSync('ffmpeg', [
    '-v', 'error', '-i', path,
    '-vf', `select='eq(n,0)+eq(n,${duration - 1})',scale=iw/4:ih/4`,
    '-fps_mode', 'vfr', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
  ])
  const size = width / 4 * height / 4 * 3
  assert.equal(pixels.length, 2 * size, path)
  return [pixels.subarray(0, size), pixels.subarray(size)]
}

// The source pattern changes over time. Check that each endpoint resembles
// its own source frame more closely than the opposite one, above the overlay.
function distance(a, b) {
  let sum = 0
  for (let i = 0; i < a.length * 2 / 3; i++) sum += Math.abs(a[i] - b[i])
  return sum
}

export function verify(path, scene) {
  const { width, height, fps, duration, layers } = scene
  const { streams: [video] } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', path,
  ]))
  assert.equal(video.width, width, path)
  assert.equal(video.height, height, path)
  assert.equal(Number(video.nb_frames), duration, path)
  assert.equal(video.avg_frame_rate, fps + '/1', path)
  assert.equal(video.codec_name, 'h264', path)

  const source = layers.some(layer => layer.type === 'video') && endpoints('out/public/signal.mp4', scene)
  for (const [n, pixels] of endpoints(path, scene).entries()) {
    function at(x, y, channel) {
      return pixels[3 * (y * (width / 4) + x) + channel]
    }
    if (source) assert.ok(distance(pixels, source[n]) < distance(pixels, source[1 - n]), 'Frozen clip in ' + path)

    for (const layer of layers) {
      if (layer.type === 'rect' && layer.id.startsWith('bar-')) {
        const x = Math.round((layer.x + layer.width / 2) / 4)
        const top = Math.round(layer.y.keyframes[n][1] / 4)
        // The green bar must start within a few pixels of the expected top.
        assert.ok(at(x, top - 2, 1) < 100 && at(x, top + 2, 1) > 150, layer.id + ' in ' + path)
      }
      if (layer.type === 'text') {
        const x = Math.round(layer.x.keyframes[n][1] / 4)
        let white = 0
        for (let y = layer.y / 4; y < (layer.y + layer.lineHeight) / 4; y++) {
          for (let i = x; i < x + 60; i++) {
            if (Math.min(at(i, y, 0), at(i, y, 1), at(i, y, 2)) > 190) white++
          }
        }
        assert.ok(white > 50, 'Missing title in ' + path)
      }
    }
  }
}
