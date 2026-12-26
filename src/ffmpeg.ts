import { spawn } from 'node:child_process'

/** Always collect stderr, even while the caller is blocked on an input or output pipe. */
export function ffmpeg(args: string[]) {
  const child = spawn('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', ...args], {
    windowsHide: true,
  })
  let tail = ''
  child.stderr.setEncoding('utf8').on('data', chunk => {
    tail = (tail + chunk).slice(-8192)
  })
  // On failure FFmpeg may close stdin before its diagnostic reaches stderr.
  child.stdin.on('error', () => {})
  const done = new Promise<Error | null>(resolve => {
    child.once('error', resolve)
    child.once('close', (status, signal) => {
      resolve(status === 0 ? null : new Error(tail.trim() || `ffmpeg exited with ${signal ?? status}`))
    })
  })
  return { child, done }
}
