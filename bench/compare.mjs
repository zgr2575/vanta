// Run from the checkout after npm ci and npm run build:native.
// Keep the renderer, fixtures and process constant. Only the scan changes.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { setImmediate as settle } from 'node:timers/promises'

assert.equal(process.arch, 'x64')
const addon = createRequire(import.meta.url)('../extras/native/build/Release/vanta_compare.node')
assert.equal(typeof addon.difference, 'function')
process.env.VANTA_NATIVE_COMPARE = '0'
const { compare: portable } = await import('../dist/src/compare.js?portable')
delete process.env.VANTA_NATIVE_COMPARE
const { compare: native } = await import('../dist/src/compare.js?native')
const results = []
const trials = 5
const duration = 4

for (const width of [1920, 3840]) {
  const height = width * 9 / 16
  for (const change of ['same', 'local', 'dense', 'dense-threshold', 'alpha']) {
    const threshold = change === 'dense-threshold' || change === 'alpha' ? 8 : 0
    function scene(edit) {
      const patch = edit && (change === 'local' || change === 'alpha')
      return { width, height, fps: 30, duration,
        background: change === 'alpha' ? 'transparent' : edit && change.startsWith('dense') ? '#243e62' : '#141f34',
        layers: [
          { id: 'motion', type: 'rect', width: width * .3, height: height * .22, radius: 12, fill: '#217ce8',
            x: { keyframes: [[0, 0], [duration - 1, width * .6]] }, y: height * .15 },
          { id: 'badge', type: 'rect', x: width * .4, y: height * .6, width: width * .1, height: height * .1, radius: 8,
            fill: (patch ? '#ff9138' : '#3f82df') + (change === 'alpha' ? '60' : '') },
        ] }
    }
    const a = scene(false), b = scene(true)
    const run = fn => fn(a, '.', b, '.', { threshold })
    const expected = await run(portable)
    assert.deepEqual(await run(native), expected)
    const samples = { portable: [], native: [] }
    for (let i = 0; i < trials; i++) {
      const order = i % 2 ? ['native', 'portable'] : ['portable', 'native']
      for (const name of order) {
        await settle()
        const start = performance.now()
        const report = await run(name === 'portable' ? portable : native)
        samples[name].push(performance.now() - start)
        assert.deepEqual(report, expected)
      }
    }
    const median = times => times.toSorted((x, y) => x - y)[trials >> 1]
    const portableMs = median(samples.portable), nativeMs = median(samples.native)
    results.push({ width, height, change, threshold, portableMs, nativeMs, ratio: portableMs / nativeMs, samples })
  }
}
console.log(JSON.stringify({ cpu: cpus()[0].model, node: process.version, platform: process.platform, duration, trials, results }, null, 2))
