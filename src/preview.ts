import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { basename, dirname, resolve } from 'node:path'
import { prepare } from './draw.js'
import { loadProject, ProjectError, walk } from './load.js'
import { activeClips, videoFrames, videoStream } from './media.js'
import { holds } from './timeline.js'
import { previewHtml, previewJs } from './preview-ui.js'
import type { Project } from './types.js'

// Keep compressed responses only. The byte cap bounds large captures, while
// the entry cap bounds tiny thumbnails, and no entry survives a project edit.
function responseCache() {
  const entries = new Map<string, Buffer>()
  let bytes = 0
  const limit = 16 * 1024 * 1024
  return {
    get(key: string) {
      const hit = entries.get(key)
      if (hit) {
        entries.delete(key)
        entries.set(key, hit)
      }
      return hit
    },
    put(key: string, body: Buffer) {
      if (body.length > limit) return
      while (entries.size >= 64 || bytes + body.length > limit) {
        const oldest = entries.keys().next().value!
        bytes -= entries.get(oldest)!.length
        entries.delete(oldest)
      }
      entries.set(key, body)
      bytes += body.length
    },
  }
}

function playback(project: Project, base: string) {
  const clips = activeClips(project, 0, project.duration)
  const cache = responseCache()
  const stills = holds(project, 0, project.duration)
  let current: ReturnType<typeof videoStream> | undefined
  let idle: NodeJS.Timeout | undefined
  let last = -1
  let videos: Awaited<ReturnType<typeof videoFrames>> | undefined

  function close() {
    clearTimeout(idle)
    const stream = current
    current = undefined
    videos = undefined
    return stream?.return(undefined)
  }

  async function read(frame: number) {
    if (!clips.length) return
    clearTimeout(idle)
    try {
      const visible = activeClips(project, frame, frame + 1)
      if (!visible.length) {
        await close()
        return
      }
      if (visible.length < clips.filter(c => c.start <= frame && frame < c.end).length) {
        // A clip can be invisible at this instant but visible elsewhere in
        // the range. A one-frame seek skips its source entirely.
        await close()
        return videoFrames(project, base, frame)
      }
      // Playback can skip a few display frames. For a backward or distant
      // seek open at the requested timestamp. Don't decode a clip that
      // started and ended entirely inside the skipped interval.
      if (current && (frame < last || frame > last + 6 ||
          clips.some(c => c.start > last && c.end <= frame))) await close()
      if (!current) {
        current = videoStream(project, base, frame, project.duration)
        last = frame - 1
      }
      while (last < frame) {
        const next = await current.next()
        if (next.done) throw new Error('Unexpected end of preview')
        videos = next.value
        last++
      }
      idle = setTimeout(() => { void close() }, 1000).unref()
      return videos
    } catch (error) {
      await close()
      throw error
    }
  }

  return {
    close, cache, read,
    key(frame: number, inspect: boolean) {
      // Inspection can name a specific frame in a diagnostic. Only ordinary
      // image requests can share one response for an entire static hold.
      if (inspect) return 'inspect/' + frame
      const hold = stills.find(h => h.frame <= frame && frame < h.frame + h.repeat)
      return 'frame/' + (hold?.frame ?? frame)
    },
  }
}

export async function startPreview(file: string, port: number): Promise<Server> {
  file = resolve(file)
  const baseDir = dirname(file)

  async function stamp(path: string) {
    const info = await stat(path, { bigint: true }).catch(() => null)
    return info ? [info.ino, info.mtimeNs, info.ctimeNs, info.size].join('/') : ''
  }

  async function load(revision: number, files: Map<string, Promise<string>>) {
    function track(path: string) {
      if (!files.has(path)) files.set(path, stamp(path))
    }
    track(file)
    const project = await loadProject(file, track)
    for (const font of project.fonts ?? []) track(resolve(baseDir, font.src))
    for (const { layer } of walk(project.layers)) {
      if (layer.type === 'image' || layer.type === 'video') track(resolve(baseDir, layer.src))
    }
    const { width, height, fps, duration } = project
    const info = { name: basename(file), revision, width, height, fps, duration }
    const { draw } = await prepare(project, baseDir)
    return { info, draw, playback: playback(project, baseDir) }
  }

  // Poll on demand. Atomic saves replace the inode. Keep failed loads cached
  // until the next edit too, so polling doesn't re-execute a broken TS module.
  let files = new Map<string, Promise<string>>()
  let revision = 0
  let current: ReturnType<typeof load> | undefined
  let queue = Promise.resolve()
  function retire() {
    const old = current
    if (old) queue = queue.then(async () => {
      const previous = await old.catch(() => undefined)
      await previous?.playback.close()
    })
  }
  async function snapshot(poll: boolean) {
    const existing = current
    // The browser polls /project. Avoid restatting all assets on each
    // playback tick when the client has already pinned a revision.
    const paths = poll ? [...files.keys()] : [file]
    const tracked = files
    const changed = !existing || (await Promise.all(paths.map(async path =>
      await stamp(path) !== await tracked.get(path)))).some(Boolean)
    if (changed && current === existing) {
      retire()
      files = new Map()
      current = load(++revision, files)
    }
    return current!
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")

    function json(status: number, data: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }

    const { host, origin, 'sec-fetch-site': site } = req.headers
    const suffix = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort
    if ((host !== '127.0.0.1' + suffix && host !== 'localhost' + suffix) ||
        (origin && origin !== 'http://' + host) || (site && site !== 'same-origin' && site !== 'none')) {
      return json(403, { error: 'Local preview only' })
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      return json(405, { error: 'Expected GET' })
    }
    const path = req.url ?? ''
    if (path === '/' || path === '/preview.js') {
      res.setHeader('Content-Type', path === '/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8')
      res.end(path === '/' ? previewHtml : previewJs)
      return
    }
    const match = /^\/(frame|inspect)\/(0|[1-9]\d*)(?:\?rev=(\d+))?$/.exec(path)
    if (!match && path !== '/project') return json(404, { error: 'Unknown endpoint' })
    try {
      const { info, draw, playback } = await snapshot(!match?.[3])
      if (!match) return json(200, info)
      const [, mode, index, rev] = match
      if (rev && rev !== String(info.revision)) return json(409, { error: 'Project changed' })
      const frame = Number(index)
      if (!Number.isSafeInteger(frame) || frame >= info.duration) return json(400, { error: 'Frame outside project' })

      // A prepared renderer reuses one canvas. Serialize through PNG encoding
      // and keep simultaneous tabs from spawning unbounded video decoders.
      const task = queue.then(async () => {
        if (res.destroyed) return
        if (info.revision !== revision) return json(409, { error: 'Project changed' })
        const inspect = mode === 'inspect'
        const key = playback.key(frame, inspect)
        let body = playback.cache.get(key)
        if (!body) {
          const { canvas, bounds, issues } = draw(frame, await playback.read(frame), inspect)
          const png = await canvas.encode('png', { compressionLevel: 1 })
          body = inspect
            ? Buffer.from(JSON.stringify({ bounds, issues, image: 'data:image/png;base64,' + png.toString('base64') }))
            : png
          playback.cache.put(key, body)
        }
        res.writeHead(200, { 'Content-Type': inspect ? 'application/json; charset=utf-8' : 'image/png' })
        res.end(body)
      })
      queue = task.catch(() => {})
      await task
    } catch (error) {
      const location = error instanceof ProjectError && error.line ? ':' + error.line + ':' + error.column : ''
      const message = error instanceof Error ? error.message : String(error)
      json(422, { error: basename(file) + location + '\n' + message })
    }
  })
  server.once('close', retire)
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}
