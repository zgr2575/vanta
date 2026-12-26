import assert from 'node:assert/strict'
import { cpus, release } from 'node:os'
import { fileURLToPath } from 'node:url'
import { prepare } from '../../dist/src/draw.js'
import { prepareGpu } from '../../dist/src/gpu.js'
import { loadProject } from '../../dist/src/load.js'

const scene = await loadProject(fileURLToPath(new URL('../../examples/gpu.ts', import.meta.url)))
process.env.VANTA_GPU = '1'
process.env.VANTA_NATIVE_MOTION = '0'
const start = performance.now()
const skia = await prepare(scene, '.')
assert.deepEqual(skia.issues, [])
const ready = performance.now()
const gpu = prepareGpu(scene)
const started = performance.now()
assert.ok(gpu, 'A Direct3D 11 hardware device and npm run build:gpu are required')

const cpuFrame = frame => skia.draw(frame).canvas.data()
const gpuFrame = frame => gpu.draw(frame)
function run(draw) {
  const start = performance.now()
  for (let frame = 0; frame < scene.duration; ++frame) draw(frame)
  return performance.now() - start
}

try {
  // Warm both renderers and compare all four channels at every pixel.
  for (let f = 0; f < scene.duration; ++f) assert.ok(gpuFrame(f).equals(cpuFrame(f)), 'Mismatch at frame ' + f)
  const cpuMs = [], gpuMs = []
  for (let i = 0; i < 3; i++) {
    if (i % 2 === 0) cpuMs.push(run(cpuFrame))
    gpuMs.push(run(gpuFrame))
    if (i % 2 !== 0) cpuMs.push(run(cpuFrame))
  }
  const median = values => values.toSorted((a, b) => a - b)[1]
  console.log(JSON.stringify({
    platform: [process.platform, release(), process.arch], cpu: cpus()[0].model, gpu: gpu.adapter, node: process.version,
    width: scene.width, height: scene.height, fps: scene.fps, framesVerified: scene.duration, layers: scene.layers.length,
    setupMs: { skia: ready - start, d3d11: started - ready },
    drawAndReadbackMs: { skia: cpuMs, d3d11: gpuMs },
    medianDrawSpeedup: median(cpuMs) / median(gpuMs),
  }, null, 2))
} finally {
  gpu.close()
}
