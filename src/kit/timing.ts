// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { cubicBezier as bz, type Easing } from '../motion-design.js'
import { animate, spring } from '../time.js'

type Knots = readonly (readonly [frame: number, value: number])[]
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export const mix = (p: number, from: number, to: number) => from + (to - from) * p
export const logMix = (p: number, from: number, to: number) =>
  Math.exp(mix(p, Math.log(Math.max(1e-3, from)), Math.log(Math.max(1e-3, to))))
export const expo = (rate = 6): Easing => t =>
  rate === 0 ? clamp(t) : Math.expm1(-rate * clamp(t)) / Math.expm1(-rate)
const expoOut = expo()
export const ease = {
  out: bz(0.16, 1, 0.3, 1),
  soft: bz(0.22, 1, 0.36, 1),
  snap: bz(0.05, 0.9, 0.1, 1),
  inOut: bz(0.87, 0, 0.13, 1),
  glide: bz(0.76, 0, 0.24, 1),
  in: bz(0.7, 0, 0.84, 0),
  back: bz(0.34, 1.36, 0.64, 1),
  linear: (t: number) => t,
  expoOut,
  expoIn: (t: number) => 1 - expoOut(1 - t),
  expoInOut: (t: number) => t < 0.5 ? (1 - expoOut(1 - 2*t))/2 : (1 + expoOut(2*t - 1))/2,
}

export function at(frame: number, start: number, frames: number, curve: Easing = ease.out) {
  if (frames <= 0) return Number(frame >= start)
  return curve(clamp((frame - start) / frames))
}

/** Half the remaining distance is covered every halfLife frames. */
export function approach(frame: number, start: number, halfLife = 6) {
  return 1 - 2 ** (-Math.max(0, frame - start) / Math.max(0.001, halfLife))
}

export function settle(frame: number, start: number, halfLife = 8) {
  const x = Math.max(0, frame - start) * 1.6783469900166608 / Math.max(0.001, halfLife)
  return 1 - (1 + x) * Math.exp(-x)
}

export function envelope(frame: number, start: number, end: number, fadeIn = 12, fadeOut = 10) {
  return Math.min(at(frame, start, fadeIn), 1 - at(frame, end - fadeOut, fadeOut, ease.in))
}

/** Precompute the slopes once. A held value or reversal stops without ringing. */
export function spline(knots: Knots): (frame: number) => number {
  const count = knots.length
  if (!count) throw new RangeError('Expected one or more points')
  const intervals: number[] = []
  const slopes: number[] = []
  const tangents = Array<number>(count).fill(0)
  for (let i = 0; i < count; i++) {
    const [t, value] = knots[i]
    if (!Number.isFinite(t) || !Number.isFinite(value)) throw new RangeError('Points must be finite')
    if (!i) continue
    const dt = t - knots[i - 1][0]
    if (dt <= 0) throw new RangeError('Times must increase')
    intervals.push(dt)
    slopes.push((value - knots[i - 1][1]) / dt)
    if (i < 2 || slopes[i - 2] * slopes[i - 1] <= 0) continue
    const prev = intervals[i - 2]
    tangents[i - 1] = 3 * (prev + dt) / ((2 * dt + prev) / slopes[i - 2] + (dt + 2 * prev) / slopes[i - 1])
  }
  return frame => {
    if (frame <= knots[0][0]) return knots[0][1]
    if (frame >= knots[count - 1][0]) return knots[count - 1][1]
    let i = 0, hi = count - 1
    while (i + 1 < hi) {
      const mid = (i + hi) >>> 1
      if (knots[mid][0] > frame) hi = mid
      else i = mid
    }
    const h = intervals[i], t = (frame - knots[i][0]) / h
    return mix(t * t * (3 - 2 * t), knots[i][1], knots[i + 1][1]) +
      t * (1 - t) * h * ((1 - t) * tangents[i] - t * tangents[i + 1])
  }
}

export const springs = {
  ui: { damping: 26, stiffness: 220, mass: 0.9 },
  card: { damping: 18, stiffness: 160, mass: 1 },
  pop: { damping: 11, stiffness: 240, mass: 0.7 },
  heavy: { damping: 22, stiffness: 90, mass: 1.4 },
}

export function springAt(frame: number, fps: number, start: number, config = springs.card) {
  if (!(config.mass > 0 && fps > 0)) throw new RangeError('Mass and fps must be positive')
  return spring((frame - start) / fps, config.stiffness / config.mass, config.damping / config.mass)
}

export function stagger(index: number, spacing = 3, jitter = 0, seed = 1) {
  const r = Math.sin((index + 1) * 12.9898 * seed) * 43758.5453
  return Math.max(0, Math.round(spacing * index ** 0.82 + (r - Math.floor(r) - 0.5) * 2 * jitter))
}

export interface LiveOptions {
  fps?: number
  drift?: number
  push?: number
  breath?: number
  roll?: number
  seed?: number
}

/** Spread these tracks on a group to carry motion through a reading hold. */
export function live(frames: number, options: LiveOptions = {}) {
  const { fps = 30, drift = 5, push = 0.006, roll = 0.12, breath = 0, seed = 1 } = options
  if (!(fps > 0)) throw new RangeError('Expected a positive frame rate')
  const phase = (s: number) => (Math.sin(s * 127.1 + 311.7) * 43758.5453 % 1) * Math.PI * 2
  const a = phase(seed), b = phase(seed + 7)
  const wave = (f: number, period: number, p: number) => Math.sin(2 * Math.PI * f / (fps * period) + p)
  return {
    x: animate(frames, f => drift * (0.7 * wave(f, 9.3, a) + 0.3 * wave(f, 5.1, b))),
    y: animate(frames, f => drift * 0.6 * (0.7 * wave(f, 10.7, b) + 0.3 * wave(f, 6.3, a))),
    scale: animate(frames, f => Math.exp(push * f / fps) * (1 + breath * wave(f, 7.7, a))),
    rotation: animate(frames, f => roll * wave(f, 11.3, a + 1)),
  }
}
