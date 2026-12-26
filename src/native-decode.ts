import { createCanvas, type Canvas } from '@napi-rs/canvas'
import { nativeBinding, nativeFallback } from './native.js'

type Size = [number, number]

interface Reader {
  read(): Promise<Size | undefined>
  copy(target: Uint8ClampedArray): void
  close(): void
}

interface Decoder {
  create(path: string, seek: string, filters: string): Reader
}

// Both decoders must sample before resizing. Drop the unsampled frames only
// after the same fps conversion as a full export, including its held tail.
export function videoFilter(count: number, fps: number, filter: string, offsets?: number[]) {
  const select = offsets && offsets.length !== count
    ? `,trim=end_frame=${offsets.at(-1)! + 1},select='${offsets.map(n => `eq(n,${n})`).join('+')}'` : ''
  return `tpad=stop_mode=clone:stop=-1,fps=${fps}:start_time=0:round=up${select}${filter}`
}

// Prepare the complete first canvas synchronously so the caller can fall
// back even if setup or the first copy fails. Only the generator owns reads
// after that point, and failures must propagate to the consumer.
export function decodedFrames(reader: Reader, file: string, [width, height]: Size,
  count: number, offsets?: number[]) {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  const pixels = context.createImageData(width, height)
  reader.copy(pixels.data)
  context.putImageData(pixels, 0, 0)
  return sequence()

  async function* sequence() {
    let pending: Promise<Size | undefined | { error: unknown }> | undefined
    try {
      const length = offsets?.length ?? count
      for (let i = 0; i < length; ++i) {
        if (i) {
          const next = await (pending ?? reader.read())
          pending = undefined
          if (next && 'error' in next) throw next.error
          if (!next || next[0] !== width || next[1] !== height) {
            throw new Error(`Native video decode failed at sample ${i} in ${file}`)
          }
          reader.copy(pixels.data)
        }
        // The worker may reuse the native frame only after copy. Surface
        // any prefetch error when its sample is actually requested.
        if (!offsets && i + 1 < length) pending = prefetch(reader)
        if (i) context.putImageData(pixels, 0, 0)
        yield canvas
      }
    } finally {
      // Wait before closing, preserving any consumer error on early exit.
      if (pending) await pending
      reader.close()
    }
  }
}

async function prefetch(reader: Reader) {
  try { return await reader.read() } catch (error) { return { error } }
}

// Do not commit to a decoder until a complete, filtered frame is available.
// Once we yield, a later failure must propagate instead of repeating frames.
export async function openNativeVideo(file: string, seek: number, count: number, fps: number,
  filter: string, offsets?: number[]): Promise<AsyncGenerator<Canvas, void> | undefined> {
  if (process.env.VANTA_NATIVE_DECODE !== '1') return
  if (!/\.(mp4|mov|m4v)$/i.test(file)) {
    nativeFallback('decoder', 'unsupported video container')
    return
  }
  let reader: Reader | undefined
  try {
    const addon = nativeBinding<Decoder>('decoder')
    if (!addon) return
    reader = addon.create(file, String(seek), videoFilter(count, fps, filter, offsets))
    const size = await reader.read()
    if (size) return decodedFrames(reader, file, size, count, offsets)
    nativeFallback('decoder', 'unsupported video stream or first frame unavailable')
  } catch {
    nativeFallback('decoder', 'could not initialize decoder or read the first frame')
  }
  reader?.close()
}
