import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setImmediate as yieldToLoop } from 'node:timers/promises'
import { nativeBinding, nativeFallback, recordNative } from './native.js'
import type { Project } from './types.js'

interface Encoder {
  open(path: string, width: number, height: number, fps: number, profile: string,
    codec: string, preset: string, quality: number): object
  write(handle: object, frame: Buffer, repeat: number): void
  finish(handle: object): void
  abort(handle: object): void
}

export interface FrameBlock {
  data: Buffer
  repeat: number
}

/** A false result leaves the source iterator untouched for the CLI encoder. */
export async function encodeNative(project: Project, target: string, profile: string, video: readonly string[],
  frames: AsyncIterable<FrameBlock>, mix?: (temp: string) => Promise<void>) {
  const addon = nativeBinding<Encoder>('encoder')
  if (!addon) return false
  const directory = dirname(resolve(target))
  await mkdir(directory, { recursive: true })
  const temp = join(directory, '.vanta-' + randomUUID() + '.mp4')
  const codec = video[video.indexOf('-c:v') + 1]
  const preset = video[video.indexOf('-preset') + 1]
  const quality = Number(video[video.indexOf(codec === 'libx264' ? '-crf' : '-cq') + 1])
  try {
    let handle: object
    try {
      handle = addon.open(temp, project.width, project.height, project.fps, profile, codec, preset, quality)
    } catch (error) {
      // The installed CLI might have a codec the linked SDK lacks.
      nativeFallback('encoder', (error as Error).message)
      return false
    }
    recordNative('encoder')
    let bytes = 0
    try {
      for await (const { data, repeat } of frames) {
        // Staging reads the caller's buffer synchronously. Holds reuse a
        // converted YUV frame. Yield between long runs and let Skia release
        // readback buffers on single-threaded renders.
        for (let i = 0; i < repeat; i += 32) {
          addon.write(handle, data, Math.min(32, repeat - i))
          bytes += data.byteLength
          if (bytes >= 32 * 1024 * 1024 || repeat > 32) {
            await yieldToLoop()
            bytes = 0
          }
        }
      }
      addon.finish(handle)
    } finally {
      addon.abort(handle)
    }
    if (mix) await mix(temp)
    else await rename(temp, target)
    return true
  } finally {
    await rm(temp, { force: true })
  }
}
