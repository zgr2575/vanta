import { realpath } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { compare } from './compare.js'
import { loadProject, ProjectError } from './load.js'
import { assets, check, diff, inspect, sheet, still } from './review.js'
import { parseFrame } from './time.js'

const file = { type: 'string', description: 'JSON project path relative to the configured root' }
const at = { type: 'string', description: 'Frame index or seconds, e.g. 24 or 0.8s' }
const count = { type: 'integer', minimum: 1, maximum: 64 }
const compareFields = { other: file, at, threshold: { type: 'integer', minimum: 0, maximum: 255 } }

function tool(name: string, description: string, extra: object = {}, required = ['file']) {
  return {
    name, description, annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', required, properties: { file, ...extra }, additionalProperties: false },
  }
}

const tools = [
  tool('check', 'Check the timeline for layout or asset problems. Optionally check one frame.', { at }),
  tool('inspect', 'Return the visible layer bounds and text at a frame.', { at }),
  tool('still', 'Draw a frame as a PNG image.', { at }),
  tool('sheet', 'Draw labeled samples across the timeline as a PNG image.', { count }),
  tool('strip', 'Draw consecutive frames starting at the specified time.', { at, count }),
  tool('diff', 'Compare layer properties and project settings by id.', { other: file }, ['file', 'other']),
  tool('compare', 'Report changed pixels across two projects or at one frame.', compareFields, ['file', 'other']),
]

async function localPath(root: string, base: string, name: string) {
  if (typeof name !== 'string' || !name || isAbsolute(name) || name.includes(':')) {
    throw new Error('Expected a relative path')
  }
  const target = resolve(base, name)
  // Check the resolved path too, so a symlink cannot point outside the root.
  for (const path of [target, await realpath(target).catch(() => target)]) {
    const rel = relative(root, path)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('Path outside the project root')
  }
  return target
}

async function open(root: string, name: string) {
  const path = await localPath(root, root, name)
  if (extname(path) !== '.json') throw new Error('MCP accepts JSON only. Compile trusted code first.')
  const project = await loadProject(path)
  const base = dirname(path)
  for (const { item } of assets(project)) await localPath(root, base, item.src)
  return { project, base, path }
}

async function run(root: string, name: string,
  args: { file: string, at?: string, count?: number, other?: string, threshold?: number }) {
  const { project, base, path } = await open(root, args.file)
  const frame = args.at === undefined ? undefined : parseFrame(String(args.at), project.fps, project.duration)
  switch (name) {
    case 'check': return check(project, path, frame)
    case 'inspect': return inspect(project, base, frame ?? 0)
    case 'still': return still(project, base, frame ?? 0)
    case 'sheet': return sheet(project, base, args.count)
    case 'strip': return sheet(project, base, args.count, frame ?? 0)
    case 'diff': return diff(project, (await open(root, args.other!)).project)
    case 'compare': {
      const extra = Object.keys(args).find(key => key !== 'file' && !Object.hasOwn(compareFields, key))
      if (extra !== undefined) throw new Error(`Unexpected compare argument: ${extra}`)
      const other = await open(root, args.other!)
      return compare(project, base, other.project, other.base, { frame, threshold: args.threshold })
    }
    default: throw new Error('Unknown tool')
  }
}

function send(id: unknown, result: unknown, error?: { code: number, message: string }) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result, error }) + '\n')
}

// Keep requests sequential. Concurrent tool calls should not allocate multiple
// full-resolution timelines or compete with a running render for memory.
export async function serve(directory: string) {
  const root = await realpath(directory)
  const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let request
    try {
      request = JSON.parse(line)
    } catch {
      send(null, undefined, { code: -32700, message: 'Invalid JSON' })
      continue
    }
    if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      send(null, undefined, { code: -32600, message: 'Invalid request' })
      continue
    }
    const { id, method, params } = request
    if (id === undefined) continue
    if (method === 'initialize') {
      send(id, {
        protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {} }, serverInfo: { name: 'vanta', version: '0.2.0' },
      })
    } else if (method === 'ping') send(id, {})
    else if (method === 'tools/list') send(id, { tools })
    else if (method === 'tools/call') {
      if (!tools.some(t => t.name === params?.name) || !params?.arguments?.file) {
        send(id, undefined, { code: -32602, message: 'Expected a valid tool and file argument' })
        continue
      }
      try {
        const data = await run(root, params.name, params.arguments)
        const item = Buffer.isBuffer(data)
          ? { type: 'image', data: data.toString('base64'), mimeType: 'image/png' }
          : { type: 'text', text: JSON.stringify(data) }
        send(id, { content: [item] })
      } catch (error) {
        const text = error instanceof ProjectError ? JSON.stringify({ error: error.message, ...error }) : String(error)
        send(id, { isError: true, content: [{ type: 'text', text }] })
      }
    } else send(id, undefined, { code: -32601, message: 'Method not found' })
  }
}
