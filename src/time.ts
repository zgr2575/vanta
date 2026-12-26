import type { Ease, Scalar } from './types.js'

const curves: Record<Ease, (t: number) => number> = {
  linear: t => t,
  in: t => t ** 3,
  out: t => 1 - (1 - t) ** 3,
  inOut: t => t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3,
  step: () => 0,
}

/** Times outside the keyframe range hold the nearest endpoint. */
export function sample(value: Scalar | undefined, frame: number, fallback = 0): number {
  if (value === undefined) return fallback
  if (typeof value === 'number') return value
  const { keyframes: keys, ease = 'linear' } = value
  if (frame <= keys[0][0]) return keys[0][1]
  let left = 0
  let right = keys.length
  while (right - left > 1) {
    const mid = (left + right) >>> 1
    if (frame < keys[mid][0]) right = mid
    else left = mid
  }
  const [start, a] = keys[left]
  if (right === keys.length) return a
  const [end, b] = keys[right]
  return a + (b - a) * curves[ease]((frame - start) / (end - start))
}

export function tween(from: number, to: number, frames: number, ease: Ease = 'inOut', delay = 0): Scalar {
  return { keyframes: [[delay, from], [delay + frames, to]], ease }
}

/** Sample once at authoring time. Even custom curves travel as plain JSON. */
export function animate(frames: number, fn: (frame: number) => number): Scalar {
  if (!Number.isSafeInteger(frames) || frames < 1) throw new RangeError('Expected a positive frame count')
  return { keyframes: Array.from({ length: frames }, (_, frame) => [frame, fn(frame)]) }
}

/** Unit-mass damped oscillator released from rest. Time is in seconds. */
export function spring(seconds: number, stiffness = 160, damping = 18): number {
  if (stiffness <= 0 || damping < 0) throw new RangeError('Invalid spring parameters')
  if (seconds <= 0) return 0
  const a = damping / 2
  const w = Math.sqrt(Math.abs(stiffness - a * a))
  if (w === 0) return 1 - (1 + a * seconds) * Math.exp(-a * seconds)
  if (stiffness < a * a) {
    return 1 - ((a + w) * Math.exp((w - a) * seconds) - (a - w) * Math.exp((-w - a) * seconds)) / (2 * w)
  }
  return 1 - Math.exp(-a * seconds) * (Math.cos(w * seconds) + a / w * Math.sin(w * seconds))
}

export function parseFrame(at: string, fps: number, duration: number): number {
  const frame = /^\d+(\.\d+)?s$/.test(at) ? Math.round(parseFloat(at) * fps)
    : /^\d+$/.test(at) ? Number(at) : NaN
  if (!(frame >= 0 && frame < duration)) throw new RangeError(`Expected a frame in [0, ${duration - 1}] or seconds, e.g. 0.5s`)
  return frame
}
