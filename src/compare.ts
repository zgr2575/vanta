import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { setImmediate as yieldToLoop } from 'node:timers/promises'
import { createCanvas, type Canvas } from '@napi-rs/canvas'
import { loadRenderer } from './export.js'
import { activeClips, videoStream } from './media.js'
import { assets } from './review.js'
import { frameRuns } from './timeline.js'
import type { Bounds, Project } from './types.js'

export interface CompareOptions {
  frame?: number
  threshold?: number
  heatmap?: string
}

type Box = Pick<Bounds, 'x' | 'y' | 'width' | 'height'>
type Difference = { count: number, bounds: Box } | null
type ComparePixels = (a: Buffer, b: Buffer, mask: Uint8Array, width: number, threshold: number) => Difference | undefined

// Only load the locally built Node-API extension. A normal install contains
// source only. Neither the input project nor cwd chooses the binary.
function nativeKernel(): ComparePixels | undefined {
  if (process.arch !== 'x64' || process.env.VANTA_NATIVE_COMPARE === '0') return
  try {
    return createRequire(import.meta.url)('../../extras/native/build/Release/vanta_compare.node').difference
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'MODULE_NOT_FOUND' && code !== 'ERR_DLOPEN_FAILED') throw error
  }
}
const scan = nativeKernel()

export interface CompareReport {
  framesCompared: number
  threshold: number
  changedFrames: number
  firstChangedFrame: number | null
  spans: { start: number, end: number }[]
  worstFrame: number | null
  maxChangedPixels: number
  maxChangedRatio: number
  bounds: Box | null
  affectedIds: string[]
  heatmap?: string
}

async function identity(path: string) {
  try {
    const { dev, ino } = await stat(path, { bigint: true })
    return `${dev}/${ino}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function protectInputs(dest: string, project: Project, base: string) {
  const existing = await identity(dest)
  for (const { item } of assets(project)) {
    const path = resolve(base, item.src)
    if (!relative(path, dest) || (existing && existing === await identity(path))) {
      throw new Error(`Heatmap would overwrite an input: ${path}`)
    }
  }
}

async function save(dest: string, canvas: Canvas) {
  const dir = dirname(dest)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, '.vanta-' + randomUUID())
  try {
    await writeFile(temp, await canvas.encode('png'), { flag: 'wx' })
    await rename(temp, dest)
  } finally {
    await rm(temp, { force: true })
  }
}

function difference(before: Canvas, after: Canvas, threshold: number, mask: Uint8Array): Difference {
  const { width, height } = before
  const a = before.data()
  const b = after.data()
  // The only unchanged frame that can need a heatmap is the first one,
  // when the mask is already empty.
  if (a.equals(b)) return null
  // A thresholded translucent change needs Skia's straight-color readback.
  // Reuse both buffers on fallback, including for a partially written mask.
  const result = scan?.(a, b, mask, width, threshold)
  if (result !== undefined) return result
  mask.fill(0)
  const pixelsA = new Uint32Array(a.buffer, a.byteOffset, mask.length)
  const pixelsB = new Uint32Array(b.buffer, b.byteOffset, mask.length)
  let count = 0, x = width, y = height, lastX = -1, lastY = -1
  for (let row = 0; row < height; row++) {
    const first = row * width
    const start = first * 4, end = start + width * 4
    if (a.compare(b, start, end, start, end) === 0) continue
    let left: Uint8Array | Uint8ClampedArray = a
    let right: Uint8Array | Uint8ClampedArray = b
    for (let col = 0; col < width; col++) {
      const p = first + col
      if (pixelsA[p] === pixelsB[p]) continue
      if (threshold) {
        // Skia premultiplies colors. Only a translucent difference needs
        // straight RGBA readback, and only for this row.
        const alpha = p * 4 + 3
        if (left === a && (a[alpha] !== 255 || b[alpha] !== 255)) {
          left = before.getContext('2d').getImageData(0, row, width, 1).data
          right = after.getContext('2d').getImageData(0, row, width, 1).data
        }
        const i = (left === a ? p : col) * 4
        if (Math.abs(left[i] - right[i]) <= threshold &&
            Math.abs(left[i + 1] - right[i + 1]) <= threshold &&
            Math.abs(left[i + 2] - right[i + 2]) <= threshold &&
            Math.abs(left[i + 3] - right[i + 3]) <= threshold) continue
      }
      mask[p] = 1
      count++
      x = Math.min(x, col)
      y = Math.min(y, row)
      lastX = Math.max(lastX, col)
      lastY = row
    }
  }
  return count ? { count, bounds: { x, y, width: lastX - x + 1, height: lastY - y + 1 } } : null
}

// A box can straddle multiple disjoint edits without covering any changed pixel.
function affected(layers: Bounds[], box: Box, mask: Uint8Array, width: number) {
  const ids = new Set<string>()
  for (const layer of layers) {
    const x = Math.max(box.x, Math.floor(layer.x))
    const end = Math.min(box.x + box.width, Math.ceil(layer.x + layer.width))
    const bottom = Math.min(box.y + box.height, Math.ceil(layer.y + layer.height))
    if (end <= x || ids.has(layer.id)) continue
    for (let y = Math.max(box.y, Math.floor(layer.y)); y < bottom; y++) {
      if (mask.subarray(y * width + x, y * width + end).includes(1)) {
        ids.add(layer.id)
        break
      }
    }
  }
  return [...ids]
}

function capture(board: Canvas, before: Canvas, after: Canvas, mask: Uint8Array) {
  const { width, height } = before
  const ctx = board.getContext('2d')
  ctx.clearRect(0, 0, board.width, height)
  ctx.drawImage(before, 0, 0)
  ctx.drawImage(after, width, 0)
  const highlight = after.getContext('2d').getImageData(0, 0, width, height)
  const pixels = highlight.data
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    const gray = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 9
    pixels[i] = mask[p] ? 255 : gray
    pixels[i + 1] = mask[p] ? 32 : gray
    pixels[i + 2] = mask[p] ? 96 : gray
    pixels[i + 3] = 255
  }
  ctx.putImageData(highlight, width * 2, 0)
}

/** Compare rendered pixels on a common frame clock. Ties keep the earliest frame. */
export async function compare(before: Project, beforeDir: string, after: Project, afterDir: string,
  options: CompareOptions = {}): Promise<CompareReport> {
  const { width, height, fps, duration } = before
  if (width !== after.width || height !== after.height || fps !== after.fps || duration !== after.duration) {
    throw new Error('Projects must have the same width, height, fps and duration')
  }
  const { frame, threshold = 0, heatmap } = options
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 255) {
    throw new RangeError('Expected an integer threshold from 0 to 255')
  }
  if (frame !== undefined && (!Number.isInteger(frame) || frame < 0 || frame >= duration)) {
    throw new RangeError(`Frame ${frame} is outside [0, ${duration})`)
  }
  if (heatmap !== undefined) {
    if (extname(heatmap).toLowerCase() !== '.png') throw new Error('Expected a .png heatmap path')
    await protectInputs(heatmap, before, beforeDir)
    await protectInputs(heatmap, after, afterDir)
  }
  const start = frame ?? 0
  const end = frame === undefined ? duration : frame + 1
  const left = await loadRenderer(before, beforeDir)
  const right = await loadRenderer(after, afterDir)
  const a = videoStream(before, beforeDir, start, end)
  const b = videoStream(after, afterDir, start, end)
  const board = heatmap ? createCanvas(width * 3, height) : undefined
  const mask = new Uint8Array(width * height)
  const report: CompareReport = {
    framesCompared: end - start, threshold, changedFrames: 0, firstChangedFrame: null, spans: [],
    worstFrame: null, maxChangedPixels: 0, maxChangedRatio: 0, bounds: null, affectedIds: [], heatmap,
  }

  // A hold is safe only if both pictures are constant. Video decoders still
  // advance in presentation order across gaps between clips.
  const combined = { ...before, layers: [...before.layers, ...after.layers] }
  const video = activeClips(combined, start, end).length > 0
  let next = start
  let readbackBytes = 0
  try {
    for (const { frame, repeat } of frameRuns(combined, start, end)) {
      while (video && next < frame) {
        await Promise.all([a.next(), b.next()])
        next++
      }
      const [av, bv] = await Promise.all([a.next(), b.next()])
      next++
      if (av.done || bv.done) throw new Error(`Missing video data at frame ${frame}`)
      const l = left.draw(frame, av.value, true)
      const r = right.draw(frame, bv.value, true)
      const diff = difference(l.canvas, r.canvas, threshold, mask)
      // Canvas readback allocates two native RGBA buffers. Pure graphics can
      // otherwise run entirely in microtasks and starve their finalizers.
      readbackBytes += width * height * 8
      if (readbackBytes >= 64 * 1024 * 1024) {
        await yieldToLoop()
        readbackBytes = 0
      }
      if (!diff) {
        if (board && frame === start) capture(board, l.canvas, r.canvas, mask)
        continue
      }
      report.changedFrames += repeat
      report.firstChangedFrame ??= frame
      const span = report.spans.at(-1)
      if (span?.end === frame) span.end += repeat
      else report.spans.push({ start: frame, end: frame + repeat })
      if (diff.count <= report.maxChangedPixels) continue
      report.worstFrame = frame
      report.maxChangedPixels = diff.count
      report.maxChangedRatio = diff.count / mask.length
      report.bounds = diff.bounds
      report.affectedIds = affected([...l.bounds, ...r.bounds], diff.bounds, mask, width)
      if (board) capture(board, l.canvas, r.canvas, mask)
    }
  } finally {
    await Promise.all([a.return(undefined), b.return(undefined)])
    // A caller can also issue a long series of one-frame comparisons.
    if (readbackBytes) await yieldToLoop()
  }
  if (board && heatmap) await save(heatmap, board)
  return report
}
