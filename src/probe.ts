import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { walk } from './load.js'
import type { Issue, Project, Track } from './types.js'

interface Stream {
  codec_type: string
  codec_name?: string
  duration?: string
  disposition?: { attached_pic?: number }
}

async function probe(file: string) {
  const { stdout } = await promisify(execFile)('ffprobe', [
    '-v', 'error', '-protocol_whitelist', 'file', '-of', 'json',
    '-show_entries', 'stream=codec_type,codec_name,duration:stream_disposition=attached_pic:format=duration',
    file,
  ], { windowsHide: true, timeout: 30_000 })
  const info: { streams: Stream[], format?: { duration?: string } } = JSON.parse(stdout)
  const streams = info.streams.filter(s => s.codec_name && s.codec_name !== 'unknown' && !s.disposition?.attached_pic)
  const duration = Number(info.format?.duration)
  const audio = streams.find(s => s.codec_type === 'audio')
  const video = streams.find(s => s.codec_type === 'video')
  if (!audio && !video) throw new Error('No recognizable audio or video stream')
  return { audio, video, duration }
}

/** Container duration in seconds. Some formats only expose stream durations. */
export async function mediaDuration(file: string): Promise<number> {
  const { audio, video, duration } = await probe(resolve(file))
  const seconds = duration || Math.max(Number(audio?.duration) || 0, Number(video?.duration) || 0)
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`No duration available for ${file}`)
  return seconds
}

/** Probe each distinct local file once. Timing diagnostics apply to each use. */
export async function probeProject(project: Project, baseDir: string): Promise<Issue[]> {
  const issues: Issue[] = []
  const files = new Map<string, Awaited<ReturnType<typeof probe>> | Issue>()
  const tolerance = Math.max(1 / project.fps, 0.05) // Allow frame rounding and AAC padding.

  async function check(item: Track, path: string, start: number, end: number, id?: string) {
    const file = resolve(baseDir, item.src)
    let info = files.get(file)
    if (!info) {
      if (!(await stat(file).catch(() => null))?.isFile()) {
        info = { severity: 'error', code: 'missing-asset', message: `Missing media: ${item.src}` }
      } else {
        try {
          info = await probe(file)
        } catch (error) {
          const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'FFprobe is required for media checks' : `Cannot read media: ${item.src}`
          info = { severity: 'error', code: 'invalid-media', message }
        }
      }
      files.set(file, info)
    }
    if ('code' in info) {
      issues.push({ ...info, id, path: path + '/src' })
      return
    }
    if (start >= end) return
    const trim = item.trim ?? 0
    const window = (end - start) / project.fps
    function report(code: string, message: string, field = 'src', severity: Issue['severity'] = 'error') {
      issues.push({ code, id, path: path + '/' + field, frame: start, severity, message: `${item.src}: ${message}` })
    }
    const kinds: ('video' | 'audio')[] = []
    if (id) kinds.push('video')
    if ((item.volume ?? (id ? 0 : 1)) > 0) kinds.push('audio')
    for (const kind of kinds) {
      const stream = info[kind]
      if (!stream) {
        report('missing-' + kind, `No ${kind} stream`, id && kind === 'audio' ? 'volume' : 'src')
        continue
      }
      const remaining = (Number(stream.duration) || info.duration) - trim
      if (!Number.isFinite(remaining)) continue
      if (remaining <= 0) {
        report('trim-out-of-range', `Trim leaves no playable ${kind}`, 'trim')
      } else if (item.duration !== undefined && remaining + tolerance < window) {
        const effect = kind === 'video' ? 'The final frame will hold' : 'The remaining audio will be silent'
        report('short-' + kind, `Only ${remaining.toFixed(3)} s left for ${window.toFixed(3)} s. ${effect}`, 'duration', 'warning')
      } else if (kind === 'audio' && item.duration === undefined && remaining > window + tolerance) {
        report('truncated-audio', `The timeline cuts off ${(remaining - window).toFixed(3)} s of audio`, 'src', 'warning')
      }
    }
  }

  for (const { layer, path, start, end } of walk(project.layers, '/layers', 0, project.duration)) {
    if (layer.type === 'video') await check(layer, path, start, end, layer.id)
  }
  for (const [i, track] of (project.audio ?? []).entries()) {
    const start = track.start ?? 0
    await check(track, '/audio/' + i, start, Math.min(project.duration, start + (track.duration ?? Infinity)))
  }
  return issues
}
