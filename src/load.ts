import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Ajv } from 'ajv'
import { findNodeAtLocation, parseTree, printParseErrorCode, type ParseError } from 'jsonc-parser'
import schema from './project.schema.json' with { type: 'json' }
import type { Layer, Project } from './types.js'

const validate = new Ajv({ strictRequired: false, ownProperties: true }).compile<Project>(schema)
const common = ['id', 'type', 'start', 'duration', 'x', 'y', 'width', 'height', 'scale', 'rotation', 'opacity']
const shape = ['fill', 'radius', 'stroke', 'strokeWidth']
const fields = {
  group: ['children', 'clip'],
  text: ['text', 'fontFamily', 'fontSize', 'fontWeight', 'color', 'align', 'lineHeight', 'wrap'],
  image: ['src', 'fit'],
  video: ['src', 'fit', 'trim', 'volume'],
  rect: shape,
  ellipse: shape,
}

export class ProjectError extends Error {
  constructor(message: string, public path: string, public line?: number, public column?: number) {
    super(message)
  }
}

export function* walk(layers: Layer[], path = '/layers', offset = 0, end = Infinity):
    Generator<{layer: Layer, path: string, start: number, end: number}> {
  for (const [i, layer] of layers.entries()) {
    const start = offset + (layer.start ?? 0)
    const stop = Math.min(end, start + (layer.duration ?? Infinity))
    const key = path + '/' + i
    yield { layer, path: key, start, end: stop }
    if (layer.type === 'group') yield* walk(layer.children, key + '/children', start, stop)
  }
}

export function validateProject(data: unknown): asserts data is Project {
  if (!validate(data)) {
    const error = validate.errors!.reduce((a, b) => b.instancePath.length > a.instancePath.length ? b : a)
    const prop = error.params.additionalProperty ?? error.params.missingProperty
    const path = error.instancePath + (prop ? '/' + prop : '')
    throw new ProjectError(`${path || 'Project'} ${error.message}`, path)
  }
  const ids = new Set<string>()
  for (const { layer, path } of walk(data.layers)) {
    if (ids.has(layer.id)) throw new ProjectError(`Duplicate layer id "${layer.id}"`, path + '/id')
    ids.add(layer.id)
    for (const [name, value] of Object.entries(layer)) {
      if (value !== undefined && !common.includes(name) && !fields[layer.type].includes(name)) {
        throw new ProjectError(`${layer.type} layers do not support ${name}`, path + '/' + name)
      }
      if (typeof value !== 'object' || !value || !('keyframes' in value)) continue
      let previous = -1
      for (const [frame] of value.keyframes) {
        if (frame <= previous) throw new ProjectError('Keyframe times must increase', path + '/' + name)
        previous = frame
      }
    }
  }
}

function position(source: string, offset: number) {
  const lines = source.slice(0, offset).split('\n')
  return { line: lines.length, column: lines.at(-1)!.length + 1 }
}

export function locator(source: string) {
  const root = parseTree(source)
  return (path: string) => {
    const parts = path.split('/').slice(1).map(p => /^\d+$/.test(p) ? Number(p) : p)
    while (root && parts.length) {
      const node = findNodeAtLocation(root, parts)
      if (node) return position(source, node.offset)
      parts.pop()
    }
    return { line: 1, column: 1 }
  }
}

export async function loadProject(file: string): Promise<Project> {
  const name = resolve(file)
  const ext = extname(name)
  let data: unknown
  let source: string | undefined
  if (ext === '.json') {
    source = (await readFile(name, 'utf8')).replace(/^\uFEFF/, '')
    try {
      data = JSON.parse(source)
    } catch {
      const errors: ParseError[] = []
      parseTree(source, errors, { disallowComments: true })
      const first = errors[0]
      const { line, column } = position(source, first?.offset ?? 0)
      throw new ProjectError(first ? printParseErrorCode(first.error) : 'Invalid JSON', '', line, column)
    }
  } else if (/^\.(?:[cm]?[jt]s|[jt]sx)$/.test(ext)) {
    const { tsImport } = await import('tsx/esm/api')
    // tsImport isolates ESM imports. Node keeps CommonJS entry points separately.
    delete createRequire(import.meta.url).cache[name]
    const mod = await tsImport(pathToFileURL(name).href, import.meta.url)
    data = mod.default?.default ?? mod.default
  } else throw new Error('Expected a JSON, TypeScript, JSX or JavaScript project')

  try {
    validateProject(data)
  } catch (error) {
    if (source && error instanceof ProjectError) Object.assign(error, locator(source)(error.path))
    throw error
  }
  return data
}
