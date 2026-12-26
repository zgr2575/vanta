import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { chromium } from 'playwright-core'

// Give local modules and fonts a common origin without starting a server.
const origin = 'https://vanta.invalid'
async function localAsset(route, root) {
  const url = new URL(route.request().url())
  if (url.origin !== origin) return route.abort('blockedbyclient')
  try {
    const file = await realpath(resolve(root, decodeURIComponent(url.pathname.slice(1))))
    const path = relative(root, file)
    if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) {
      return await route.fulfill({ path: file })
    }
  } catch {
    return route.abort('failed')
  }
  return route.abort('blockedbyclient')
}

// Runs inside Chromium. Sample both the page's initial animations and any
// created by the frame hook, using absolute time to avoid accumulating drift.
async function sample({ frame, fps }) {
  const seek = () => {
    for (const animation of document.getAnimations()) {
      animation.pause()
      animation.currentTime = frame * 1000 / fps
    }
  }
  seek()
  await document.fonts.ready
  if (typeof window.renderFrame === 'function') {
    await window.renderFrame(frame, fps)
    seek()
    await document.fonts.ready
  }
  for (const font of document.fonts) {
    if (font.status === 'error') throw new Error(`Failed to load font ${font.family}`)
  }
}

async function* capture(page, input, frames, fps) {
  let failure
  page.on('pageerror', error => { failure ??= error })
  page.on('requestfailed', req => {
    failure ??= new Error(`Missing or blocked asset: ${req.url()}`)
  })
  // Stop the document clock before navigation so even short animations
  // without a fill mode survive page load at their initial time.
  const session = await page.context().newCDPSession(page)
  await session.send('Animation.enable')
  await session.send('Animation.setPlaybackRate', { playbackRate: 0 })
  await page.goto(`${origin}/${encodeURIComponent(basename(input))}`)
  for (let frame = 0; frame < frames; frame++) {
    if (failure) throw failure
    let timer
    try {
      await Promise.race([
        page.evaluate(sample, { frame, fps }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timed out sampling frame ${frame}`)), 30_000)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
    const png = await page.screenshot({ type: 'png', timeout: 30_000 })
    if (failure) throw failure
    yield png
  }
}

async function encode(images, fps, output) {
  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-threads', '2', '-i', 'pipe:0',
    '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '16',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output,
  ], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
  let tail = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { tail = (tail + chunk).slice(-8192) })
  await once(child, 'spawn')
  const done = once(child, 'close')
  try {
    // pipeline applies stdin backpressure to the async generator.
    await pipeline(images, child.stdin)
    const [code] = await done
    if (code !== 0) throw new Error(tail.trim() || `FFmpeg exited with code ${code}`)
  } catch (error) {
    child.kill()
    await done
    if (tail && ['EPIPE', 'EOF', 'ERR_STREAM_DESTROYED'].includes(error.code)) {
      throw new Error(tail.trim(), { cause: error })
    }
    throw error
  }
}

/** Render one opaque MP4 and return a Vanta video layer with an absolute src. */
export async function renderHtml({
  input, output, frames, fps = 30, width = 1280, height = 720,
  chromiumPath = process.env.VANTA_CHROMIUM,
}) {
  if (typeof input !== 'string' || !/\.html?$/i.test(input)) throw new Error('Expected a local .html file')
  if (typeof output !== 'string' || !/\.mp4$/i.test(output)) throw new Error('Expected an .mp4 output')
  if (!Number.isSafeInteger(frames) || frames < 1) throw new RangeError('Expected a positive integer frame count')
  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) throw new RangeError('Expected 0 < fps <= 240')
  for (const size of [width, height]) {
    if (!Number.isInteger(size) || size < 2 || size > 16384 || size % 2) {
      throw new RangeError('Expected even width and height from 2 to 16384')
    }
  }

  const source = await realpath(input)
  const src = resolve(output)
  await mkdir(dirname(src), { recursive: true })
  const temp = resolve(dirname(src), `.vanta-html-${randomUUID()}.mp4`)
  const browser = await chromium.launch({ executablePath: chromiumPath, headless: true }).catch(error => {
    if (!chromiumPath && error.message.includes("Executable doesn't exist")) {
      throw new Error('Set VANTA_CHROMIUM, pass --chromium or run npm run browser in extras/html.', { cause: error })
    }
    throw error
  })
  try {
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: 1,
      offline: true, serviceWorkers: 'block', acceptDownloads: false,
    })
    await context.route('**/*', route => localAsset(route, dirname(source)))
    const page = await context.newPage()
    await encode(capture(page, source, frames, fps), fps, temp)
    await rename(temp, src)
    return { id: basename(src, extname(src)), type: 'video', src, duration: frames }
  } finally {
    await browser.close()
    await rm(temp, { force: true })
  }
}
