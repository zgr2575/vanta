import { resolve } from 'node:path'
import { ffmpeg } from './ffmpeg.js'

const pixels = 160 * 90
const holdThreshold = 0.1

export interface MotionReport {
  frames: number
  holdThreshold: number
  longestHold: { start: number, frames: number } | null
  largestChanges: { frame: number, delta: number }[]
  meanDelta: number
  loop?: { delta: number, adjacentMean: number }
}

// Mean absolute change in 8-bit gray levels. Averaging the absolute values
// keeps motion visible even when the mean brightness stays the same.
function delta(a: Buffer, b: Buffer) {
  let sum = 0
  for (let i = 0; i < pixels; i++) sum += Math.abs(a[i] - b[i])
  return sum / pixels
}

export async function motion(file: string, loop = false): Promise<MotionReport> {
  const { child, done } = ffmpeg([
    '-xerror', '-protocol_whitelist', 'file', '-i', resolve(file), '-map', '0:v:0',
    '-vf', 'scale=160:90:flags=area', '-pix_fmt', 'gray', '-fps_mode', 'passthrough',
    '-f', 'rawvideo', 'pipe:1',
  ])
  const first = Buffer.alloc(pixels)
  let prev = Buffer.alloc(pixels)
  let current = Buffer.alloc(pixels)
  let frames = 0, filled = 0, start = 0
  let total = 0, opening = 0, last = 0
  let longestHold: MotionReport['longestHold'] = null
  const largestChanges: MotionReport['largestChanges'] = []

  function record(change: number) {
    last = change
    total += change
    if (frames === 1) opening = change
    if (change < holdThreshold) {
      const length = frames - start + 1
      if (!longestHold || length > longestHold.frames) longestHold = { start, frames: length }
      return
    }
    start = frames
    if (largestChanges.length === 5 && change <= largestChanges[4].delta) return
    largestChanges.push({ frame: frames, delta: change })
    largestChanges.sort((a, b) => b.delta - a.delta)
    if (largestChanges.length > 5) largestChanges.pop()
  }

  try {
    for await (const chunk of child.stdout) {
      let offset = 0
      while (offset < chunk.length) {
        const n = chunk.copy(current, filled, offset)
        filled += n
        offset += n
        if (filled < pixels) continue
        if (!frames) current.copy(first)
        else record(delta(prev, current))
        frames++
        filled = 0
        const spare = prev
        prev = current
        current = spare
      }
    }
    const error = await done
    if (error) throw error
    if (!frames || filled) throw new Error('Expected a complete video stream')
  } finally {
    if (child.exitCode === null) child.kill()
    await done
  }
  return {
    frames, holdThreshold, longestHold, largestChanges,
    meanDelta: frames > 1 ? total / (frames - 1) : 0,
    loop: loop ? { delta: delta(prev, first), adjacentMean: (opening + last) / 2 } : undefined,
  }
}
