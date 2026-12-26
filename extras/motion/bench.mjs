import assert from 'node:assert/strict'
import { motionSampler } from '../../dist/src/native-motion.js'
import { animate, sample } from '../../dist/src/time.js'

process.env.VANTA_NATIVE_MOTION = '1'

function median(samples) {
  return +samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(3)
}

function measure(track) {
  const layers = Array.from({ length: 1024 }, (_, i) => ({
    id: 'bar-' + i, type: 'rect', x: track(i), start: i % 3, width: 4, height: 10, fill: 'red',
  }))
  const project = { layers, width: 512, height: 256, duration: 180, fps: 30 }
  function run(read, motion) {
    let sum = 0
    for (let f = 0; f < project.duration; f++) {
      motion?.beginFrame(f)
      for (const layer of layers) {
        if (f >= layer.start) sum += read(layer.x, f - layer.start)
      }
    }
    return sum
  }
  const expected = run(sample)
  const ts = [], native = [], setup = [], total = []
  for (let r = 0; r < 15; r++) {
    for (const enabled of r % 2 ? [true, false] : [false, true]) {
      const start = performance.now()
      const motion = enabled ? motionSampler(project) : undefined
      const ready = performance.now()
      const sum = run(motion?.sample ?? sample, motion)
      const end = performance.now()
      if (enabled) assert.ok(motion, 'Build the motion addon with npm run build:motion')
      assert.equal(sum, expected)
      if (r < 4) continue
      if (enabled) {
        setup.push(ready - start)
        native.push(end - ready)
        total.push(end - start)
      } else ts.push(end - ready)
    }
  }
  return { typescript: median(ts), setup: median(setup), native: median(native), withSetup: median(total) }
}

console.log('Sampling 1,024 tracks over 180 frames, median milliseconds of 11 warm runs')
console.table({
  dense: measure(i => animate(180, f => i + f)),
  sparse: measure(i => ({ keyframes: Array.from({ length: 32 }, (_, k) => [6 * k, i + k]), ease: 'inOut' })),
})
