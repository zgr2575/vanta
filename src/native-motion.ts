import { walk } from './load.js'
import { nativeBinding } from './native.js'
import { sample } from './time.js'
import type { Ease, Project, Scalar } from './types.js'

type Track = Exclude<Scalar, number>
interface MotionBinding {
  sample(data: Float64Array, values: Float64Array, frame: number, frames: number, step: number): void
}

export function nativeMotionAvailable() {
  return typeof nativeBinding<MotionBinding>('motion')?.sample === 'function'
}

const maxKeys = 1_048_576
const maxCurveEntries = 65_536

/** Snapshot tracks once per prepared renderer. Leave ordinary projects on sample(). */
export function motionSampler(project: Project) {
  if (process.env.VANTA_NATIVE_MOTION !== '1') return
  const binding = nativeBinding<MotionBinding>('motion')
  if (!binding?.sample) return

  const index = new Map<Track, number>()
  const starts: number[] = []
  let keyCount = 0, active = 0, multiKey = 0
  for (const { layer, start, end } of walk(project.layers, '/layers', 0, project.duration)) {
    if (start >= end || !Number.isSafeInteger(start)) continue
    for (const value of Object.values(layer)) {
      if (!Array.isArray(value?.keyframes) || value.keyframes.length < 2 || index.has(value)) continue
      keyCount += value.keyframes.length
      if (keyCount > maxKeys) return
      if (value.keyframes.length > 2) multiKey++
      index.set(value, index.size)
      starts.push(start)
      active += end - start
    }
  }
  // Small batches and simple two-key tracks rarely pay for the copy.
  // A batch evaluates every track. Avoid work on mostly disjoint sections.
  if (multiKey < 256 || active < index.size * project.duration / 2) return

  // Compute each distinct cubic curve once with JS exponentiation. Rust powi
  // can round differently, which can move a shape across a pixel boundary.
  const table = new Map<string, number>()
  const tableStart = (index.size + keyCount) * 3
  const data = new Float64Array(tableStart + maxCurveEntries)
  let tableEnd = tableStart
  function curve(ease: Ease = 'linear', span: number) {
    if (ease === 'linear') return 0
    if (ease === 'step') return -1
    if (span === 1) return 0
    const key = ease + span
    const found = table.get(key)
    if (found !== undefined) return found
    if (tableEnd + span > data.length) return
    const offset = tableEnd
    table.set(key, offset)
    const unit: Track = { keyframes: [[0, 0], [span, 1]], ease }
    for (let i = 0; i < span; i++) data[tableEnd++] = sample(unit, i)
    return offset
  }

  let cursor = index.size * 3
  for (const [track, i] of index) {
    const { keyframes: keys, ease = 'linear' } = track
    if (ease !== 'linear' && ease !== 'step' && ease !== 'in' && ease !== 'out' && ease !== 'inOut') return
    data[i * 3] = starts[i]
    data[i * 3 + 1] = cursor
    data[i * 3 + 2] = keys.length
    const first = keys[0]?.[0]
    if (Number.isSafeInteger(first) && first >= 0 && keys[keys.length - 1]?.[0] === first + keys.length - 1) {
      // Every intermediate integer time lands on a key. All eases start at 0.
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j]
        if (!Array.isArray(key) || key[0] !== first + j || !Number.isFinite(key[1])) return
        data[cursor] = key[0]
        data[cursor + 1] = key[1]
        cursor += 3
      }
      continue
    }
    for (let j = 0; j < keys.length; j++) {
      if (!Array.isArray(keys[j])) return
      const [time, value] = keys[j]
      if (!Number.isSafeInteger(time) || time < 0 || !Number.isFinite(value)) return
      const span = j + 1 === keys.length ? 1 : keys[j + 1]?.[0] - time
      if (!Number.isSafeInteger(span) || span <= 0) return
      const code = curve(ease, span)
      if (code === undefined) return
      data[cursor++] = time
      data[cursor++] = value
      data[cursor++] = code
    }
  }
  const batch = 8
  const values = new Float64Array(index.size * batch)
  const single = values.subarray(0, index.size)
  let current = NaN, first = -1, stride = 1, offset = 0, step = 1, previousStep = 1
  return {
    beginFrame(frame: number) {
      const delta = frame - current
      offset = (frame - first) / step
      if (offset < 0 || offset >= stride || !Number.isInteger(offset)) {
        // Workers receive round-robin frames. Learn their stride only after
        // two equal increments. Irregular seeks always refill from the target.
        stride = delta === 1 || (delta === previousStep && delta > 1 && delta <= 32) ? batch : 1
        step = stride === 1 ? 1 : delta
        binding.sample(data, stride === 1 ? single : values, frame, stride, step)
        first = frame
        offset = 0
      }
      previousStep = delta
      current = frame
    },
    sample(value: Scalar | undefined, time: number, fallback = 0) {
      if (value === undefined) return fallback
      if (typeof value === 'number') return value
      const i = index.get(value)
      // A scalar can be shared by layers on different local clocks.
      if (i === undefined || time !== current - data[i * 3]) return sample(value, time)
      return values[i * stride + offset]
    },
  }
}
