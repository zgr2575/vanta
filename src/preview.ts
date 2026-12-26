import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { basename, dirname, resolve } from 'node:path'
import { prepare } from './draw.js'
import { loadProject, ProjectError } from './load.js'
import { videoFrames } from './media.js'
import { previewHtml, previewJs } from './preview-ui.js'

export async function startPreview(file: string, port: number): Promise<Server> {
  file = resolve(file)
  const baseDir = dirname(file)

  async function load(revision: number) {
    const project = await loadProject(file)
    const { width, height, fps, duration } = project
    const info = { name: basename(file), revision, width, height, fps, duration }
    const { draw } = await prepare(project, baseDir)
    return { info, project, draw }
  }

  // Poll on demand. Atomic saves replace the inode. Keep failed loads cached
  // until the next edit too, so polling doesn't re-execute a broken TS module.
  let stamp = ''
  let revision = 0
  let current: ReturnType<typeof load> | undefined
  async function snapshot() {
    const { ino, mtimeNs, ctimeNs, size } = await stat(file, { bigint: true })
    const key = [ino, mtimeNs, ctimeNs, size].join('/')
    if (!current || stamp !== key) {
      stamp = key
      current = load(++revision)
    }
    return current
  }

  let queue = Promise.resolve()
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
      const { info, project, draw } = await snapshot()
      if (!match) return json(200, info)
      const [, mode, index, rev] = match
      if (rev && rev !== String(info.revision)) return json(409, { error: 'Project changed' })
      const frame = Number(index)
      if (!Number.isSafeInteger(frame) || frame >= info.duration) return json(400, { error: 'Frame outside project' })

      // A prepared renderer reuses one canvas. Serialize through PNG encoding
      // and keep simultaneous tabs from spawning unbounded video decoders.
      const task = queue.then(async () => {
        if (res.destroyed) return
        const videos = await videoFrames(project, baseDir, frame)
        const { canvas, bounds, issues } = draw(frame, videos, mode === 'inspect')
        const png = await canvas.encode('png', { compressionLevel: 1 })
        if (mode === 'inspect') {
          // Pair the image and its diagnostics even if the file changes mid-draw.
          return json(200, { bounds, issues, image: 'data:image/png;base64,' + png.toString('base64') })
        }
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(png)
      })
      queue = task.catch(() => {})
      await task
    } catch (error) {
      const location = error instanceof ProjectError && error.line ? ':' + error.line + ':' + error.column : ''
      const message = error instanceof Error ? error.message : String(error)
      json(422, { error: basename(file) + location + '\n' + message })
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}
