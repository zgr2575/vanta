import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type Component = 'encoder' | 'decoder' | 'motion' | 'gpu'
const loaded = new Map<Component, unknown>()
const flags = { encoder: 'VANTA_NATIVE_ENCODE', decoder: 'VANTA_NATIVE_DECODE', motion: 'VANTA_NATIVE_MOTION', gpu: 'VANTA_GPU' }
const names = Object.keys(flags) as Component[]
const used = new Set<Component>()
const signatures = new Map<Component, string>()
const skipped = new Map<Component, string>()
const file = (name: Component) => resolve(import.meta.dirname, '../../extras', name, 'build/Release', 'vanta_' + name + '.node')

export function enableNative() {
  process.env.VANTA_GPU ??= 'auto'
  for (const flag of Object.values(flags)) process.env[flag] ??= '1'
}

function enabled(name: Component) {
  const value = process.env[flags[name]]
  return value === '1' || (name === 'gpu' && value === 'auto')
}

export function recordNative(name: Component) {
  used.add(name)
}

export function nativeFallback(name: Component, reason: string) {
  skipped.set(name, reason)
}

export function nativeStatus() {
  return {
    available: names.filter(name => nativeBinding(name) !== undefined),
    enabled: names.filter(enabled),
    used: [...used].sort(), fallback: Object.fromEntries(skipped),
  }
}

/** Separate native and portable cache entries, including after a local rebuild. */
export function nativeCacheKey() {
  const active = names.filter(name => enabled(name) && nativeBinding(name))
  if (!active.length) return
  return active.map(name => {
    // The same local build can be copied to multiple --part workers.
    if (!signatures.has(name)) signatures.set(name, createHash('sha256').update(readFileSync(file(name))).digest('hex'))
    return [name, process.env[flags[name]], signatures.get(name)]
  })
}

/** Optional local builds only. Project JSON must never choose a native module. */
export function nativeBinding<T>(name: Component): T | undefined {
  if (!loaded.has(name)) {
    let addon: unknown
    try {
      if (existsSync(file(name))) addon = createRequire(import.meta.url)(file(name))
      else nativeFallback(name, 'module not built')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'MODULE_NOT_FOUND' && code !== 'ERR_DLOPEN_FAILED') throw error
      nativeFallback(name, 'module or its shared libraries could not load')
    }
    loaded.set(name, addon)
  }
  return loaded.get(name) as T | undefined
}
