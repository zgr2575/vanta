import assert from 'node:assert/strict'
import test from 'node:test'
import { animate, sample } from '../src/time.js'
import { frameRuns, holds, timeline, type FrameRun } from '../src/timeline.js'
import type { Ease, Layer, Project, Scalar } from '../src/types.js'

const eases: Ease[] = ['linear', 'in', 'out', 'inOut', 'step']
const base = { width: 64, height: 64, fps: 24, duration: 60 }

test('dense, delayed and sparse tracks agree with sampling each interval in isolation', () => {
  for (const ease of eases) {
    for (const times of [[0], [0, 1, 2, 3, 4, 5], [3, 4, 5, 8, 9, 20], [1, 9, 15, 30]]) {
      const keyframes = times.map((t, i): [number, number] => [t, Math.sin(i)])
      for (let frame = -1; frame <= 32; frame += 0.25) {
        const right = times.findIndex(t => t > frame)
        const expected = right < 0 ? keyframes.at(-1)![1] : right === 0 ? keyframes[0][1]
          : sample({ keyframes: keyframes.slice(right - 1, right + 1), ease }, frame)
        assert.equal(sample({ keyframes, ease }, frame), expected)
      }
    }
  }
})

// A small per-frame oracle independent of the scheduler's span merging.
function referenceRuns(project: Project, first: number, limit: number) {
  const layers = [...timeline(project.layers, 0, project.duration)]
  const runs: FrameRun[] = []
  for (let frame = first; frame < limit; frame++) {
    const changed = layers.some(({ layer, start, end }) => {
      if (frame < start || frame > end) return false
      if (frame === start || frame === end || layer.type === 'video') return true
      const t = frame - start
      return [layer.x, layer.y].some(value => sample(value, t) !== sample(value, t - 1))
    })
    if (frame === first || changed) runs.push({ frame, repeat: 1 })
    else runs.at(-1)!.repeat++
  }
  return runs
}

test('runs match frame-by-frame changes across nested cuts, steps, plateaus and video', () => {
  let seed = 1234
  function random(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed * n / 2 ** 32)
  }
  function track(): Scalar {
    if (random(3) === 0) return 0
    let at = random(5) - 1
    const stride = 1 + random(9)
    return {
      ease: eases[random(eases.length)],
      keyframes: Array.from({ length: 1 + random(20) }, () => [at += 1 + random(stride), random(3)]),
    }
  }
  function layer(id: string, depth = 0): Layer {
    const props = { id, start: random(22), duration: 1 + random(50), x: track(), y: track() }
    if (depth < 2 && !random(3)) {
      return { ...props, type: 'group', children: [layer(id + 'a', depth + 1), layer(id + 'b', depth + 1)] }
    }
    return random(5) ? { ...props, type: 'rect', fill: 'red' } : { ...props, type: 'video', src: 'clip' }
  }
  for (let i = 0; i < 300; i++) {
    const project = { ...base, layers: Array.from({ length: random(9) }, (_, j) => layer(String(j))) }
    const first = random(base.duration)
    for (const [start, end] of [[0, base.duration], [first, first + random(base.duration - first + 1)]]) {
      const expected = referenceRuns(project, start, end)
      assert.deepEqual(holds(project, start, end), expected.filter(run => run.repeat > 1))
      assert.deepEqual([...frameRuns(project, start, end)], expected)
    }
  }
})

test('a short render inside a dense animation reads only nearby keys and skips covered tracks', () => {
  const duration = 100_000
  let reads = 0
  const keys = Array.from({ length: duration }, (_, i): [number, number] => [i, i])
  const x = { keyframes: new Proxy(keys, {
    get(target, key, receiver) {
      if (key !== 'length') reads++
      return Reflect.get(target, key, receiver)
    },
  }) }
  const layers: Layer[] = Array.from({ length: 100 }, (_, i) => ({ type: 'rect', id: String(i), fill: 'red', x }))
  assert.deepEqual(holds({ ...base, duration, layers }, 90_000, 90_010), [])
  assert.ok(reads < 100, `read ${reads} keys for ten frames`)
  assert.deepEqual(holds({ ...base, duration, layers: [
    { type: 'rect', id: 'late', fill: 'red', start: 7, x: animate(20, i => i) },
  ] }, 0, duration), [{ frame: 0, repeat: 7 }, { frame: 26, repeat: duration - 26 }])
})
