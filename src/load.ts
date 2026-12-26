import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { extname, resolve } from 'node:path'
import type { ValidateFunction } from 'ajv'
import type { Layer, Project } from './types.js'

// Rendering a valid project never needs the JSON parser used for diagnostics,
// and some commands never validate, so load both on first use.
const require = createRequire(import.meta.url)
let validator: ValidateFunction<Project> | undefined
const jsonc = (): typeof import('jsonc-parser') => require('jsonc-parser')

const common = ['id', 'type', 'start', 'duration', 'x', 'y', 'width', 'height', 'scale', 'rotation', 'opacity']
const shape = ['fill', 'radius', 'stroke', 'strokeWidth', 'shadow']
const fields = {
  mesh: ['vertices', 'faces', 'depth', 'rotateX', 'rotateY', 'perspective', 'fill', 'stroke', 'strokeWidth'],
  group: ['children', 'clip', 'clipRadius', 'clipPath', 'shadow'],
  path: ['d', 'fill', 'fillRule', 'stroke', 'strokeWidth', 'strokeProgress', 'lineCap', 'lineJoin', 'shadow'],
  text: ['text', 'fontFamily', 'fontSize', 'fontWeight', 'color', 'align', 'lineHeight', 'wrap'],
  image: ['src', 'fit'],
  video: ['src', 'fit', 'trim', 'volume', 'decodeSize'],
  rect: shape,
  ellipse: shape,
}
const allowed = Object.fromEntries(
  Object.entries(fields).map(([type, names]) => [type, new Set([...common, ...names])])
) as Record<Layer['type'], Set<string>>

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
  const validate: ValidateFunction<Project> = validator ??= require('./validate.cjs')
  if (!validate(data)) {
    const error = validate.errors!.reduce((a, b) => b.instancePath.length > a.instancePath.length ? b : a)
    const prop = error.params.additionalProperty ?? error.params.missingProperty
    const path = error.instancePath + (prop ? '/' + prop : '')
    throw new ProjectError(`${path || 'Project'} ${error.message}`, path)
  }
  checkLayers(data.layers, new Set(), () => '/layers')
}

// The rules a JSON schema cannot express. Paths are only built for errors.
function checkLayers(layers: Layer[], ids: Set<string>, parent: () => string) {
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]
    const path = () => parent() + '/' + i
    if (ids.has(layer.id)) throw new ProjectError(`Duplicate layer id "${layer.id}"`, path() + '/id')
    ids.add(layer.id)
    const names = allowed[layer.type]
    for (const name of Object.keys(layer)) {
      const value: unknown = layer[name as keyof Layer]
      if (value !== undefined && !names.has(name)) {
        throw new ProjectError(`${layer.type} layers do not support ${name}`, path() + '/' + name)
      }
      if (typeof value !== 'object' || !value || !('keyframes' in value)) continue
      const keyframes = value.keyframes as [number, number][]
      let previous = -1
      for (let k = 0; k < keyframes.length; k++) {
        const frame = keyframes[k][0]
        if (frame <= previous) throw new ProjectError('Keyframe times must increase', path() + '/' + name)
        previous = frame
      }
    }
    if (layer.type === 'group') checkLayers(layer.children, ids, () => path() + '/children')
  }
}

function position(source: string, offset: number) {
  let line = 1
  let start = 0
  for (let end = source.indexOf('\n'); end !== -1 && end < offset; end = source.indexOf('\n', start)) {
    line++
    start = end + 1
  }
  return { line, column: offset - start + 1 }
}

const pathParts = (path: string) => path.split('/').slice(1).map(p => /^\d+$/.test(p) ? Number(p) : p)

export function locator(source: string) {
  const { findNodeAtLocation, parseTree } = jsonc()
  const root = parseTree(source)
  return (path: string) => {
    const parts = pathParts(path)
    while (root && parts.length) {
      const node = findNodeAtLocation(root, parts)
      if (node) return position(source, node.offset)
      parts.pop()
    }
    return { line: 1, column: 1 }
  }
}

// Find one path without building a tree of the whole file. The source must have
// passed JSON.parse. Like locator(), stop at the deepest value that exists.
function locate(source: string, path: string) {
  let at = 0
  let found = -1
  const space = () => {
    while (source.charCodeAt(at) <= 32) at++
  }
  const string = () => {
    const start = at
    for (;;) {
      at = source.indexOf('"', at + 1)
      let slashes = 0
      while (source[at - 1 - slashes] === '\\') slashes++
      if (slashes % 2 === 0) break
    }
    return source.slice(start, ++at)
  }
  // Move past a value and the whitespace after it, to a comma or closing bracket.
  const skip = () => {
    for (let depth = 0; ;) {
      const c = source[at]
      if (c === '"') {
        string()
        continue
      }
      if (c === '{' || c === '[') depth++
      else if (c === '}' || c === ']') {
        if (!depth) return
        depth--
      } else if (c === ',' && !depth) return
      at++
    }
  }
  const enter = (part: string | number) => {
    if (source[at] !== (typeof part === 'number' ? '[' : '{')) return false
    at++
    for (let index = 0; ; index++) {
      space()
      if (source[at] === ']' || source[at] === '}') return false
      let key: string | number = index
      if (typeof part === 'string') {
        key = JSON.parse(string())
        space()
        at++ // colon
        space()
      }
      if (key === part) return true
      skip()
      if (source[at] !== ',') return false
      at++
    }
  }
  space()
  for (const part of pathParts(path)) {
    if (!enter(part)) break
    found = at
  }
  return found < 0 ? { line: 1, column: 1 } : position(source, found)
}

function syntaxError(source: string) {
  const { visit, printParseErrorCode } = jsonc()
  let failure = new ProjectError('Invalid JSON', '', 1, 1)
  const stop = {}
  try {
    visit(source, {
      onError(code, offset) {
        const { line, column } = position(source, offset)
        failure = new ProjectError(printParseErrorCode(code), '', line, column)
        throw stop
      },
    }, { disallowComments: true })
  } catch (error) {
    if (error !== stop) throw error
  }
  return failure
}

export async function loadProject(file: string, onDependency?: (file: string) => void): Promise<Project> {
  const name = resolve(file)
  const ext = extname(name)
  let data: unknown
  let source: string | undefined
  if (ext === '.json') {
    // Decoding once is faster than readFile's chunked decoding of large files.
    source = (await readFile(name)).toString('utf8')
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1)
    try {
      data = JSON.parse(source)
    } catch {
      throw syntaxError(source)
    }
  } else if (/^\.(?:[cm]?[jt]s|[jt]sx)$/.test(ext)) {
    const { importScene } = await import('./import-scene.js')
    const mod = await importScene(name, onDependency)
    data = mod.default?.default ?? mod.default
  } else throw new Error('Expected a JSON, TypeScript, JSX or JavaScript project')

  try {
    validateProject(data)
  } catch (error) {
    if (source && error instanceof ProjectError) Object.assign(error, locate(source, error.path))
    throw error
  }
  return data
}
