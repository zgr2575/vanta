import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
// Plain JavaScript scenes never need the native compiler.
let compiler: typeof import('oxc-transform') | undefined

// Resolve local imports written for NodeNext (.js in a .ts source file).
function localModule(specifier: string, parent: string, onDependency?: (file: string) => void) {
  const url = new URL(specifier, parent)
  const ext = extname(url.pathname)
  if (ext && existsSync(url)) return url
  const base = url.pathname.slice(0, url.pathname.length - ext.length)
  const extensions: Record<string, string[]> = {
    '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'],
    '': ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'],
  }
  for (const extension of extensions[ext] ?? []) {
    url.pathname = base + extension
    if (existsSync(url)) return url
  }
  // A missing .js import might be restored as .ts after an atomic save.
  if (onDependency) for (const extension of extensions[ext] ?? []) {
    url.pathname = base + extension
    onDependency(fileURLToPath(url))
  }
  return new URL(specifier, parent)
}

export async function importScene(file: string, onDependency?: (file: string) => void) {
  const entry = pathToFileURL(file)
  // Scope reloads to this entry and its relative modules. Leave bare package
  // imports alone so React and native bindings keep their original identities.
  const revision = '?vanta=' + randomUUID()
  entry.search = revision
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL
      if (!parent?.endsWith(revision) || !/^\.{1,2}\//.test(specifier)) return next(specifier, context)
      const url = localModule(specifier, parent, onDependency)
      // Report before resolving so a missing or malformed import can recover
      // without saving the parent scene a second time.
      onDependency?.(fileURLToPath(url))
      if (!url.search && /\.(?:[cm]?[jt]s|[jt]sx|json)$/.test(url.pathname)) url.search = revision
      return next(url.href, context)
    },
    load(url, context, next) {
      if (!url.endsWith(revision)) return next(url, context)
      const path = fileURLToPath(url)
      delete require.cache[path]
      if (!/\.(?:[cm]?ts|[jt]sx)$/.test(path)) return next(url, context)
      const source = readFileSync(path, 'utf8')
      compiler ??= require('oxc-transform') as typeof import('oxc-transform')
      const { code, errors } = compiler.transformSync(path, source, {
        jsx: { runtime: 'automatic', importSource: '@zgr2575/vanta' },
      })
      const error = errors.find(e => e.severity === 'Error')
      if (error) throw new SyntaxError(error.codeframe ?? error.message)
      return { format: path.endsWith('.cts') ? 'commonjs' : 'module', source: code, shortCircuit: true }
    },
  })
  try {
    return await import(entry.href)
  } finally {
    hooks.deregister()
  }
}
