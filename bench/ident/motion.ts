// Exponential approach and a critically damped step, parameterized in frames.
export function approach(frame: number, start: number, halfLife: number) {
  const elapsed = Math.max(0, frame - start)
  return 1 - 2 ** (-elapsed / halfLife)
}

export function settle(frame: number, start: number, halfway: number) {
  // (1 + t) exp(-t) = 0.5 when t is approximately 1.67835.
  const t = 1.6783469900166608 * Math.max(0, frame - start) / halfway
  return 1 - (1 + t) * Math.exp(-t)
}
