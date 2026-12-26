import type { Canvas } from '@napi-rs/canvas'
import type { Layer } from './types.js'

export interface Recording {
  type: 'recording'
  layers: Layer[]
  start?: number
  duration?: number
  canvas?: Canvas | null
}

type Item = Layer | Recording

function animated(layer: Layer) {
  return Object.values(layer).some(value => value && typeof value === 'object' && 'keyframes' in value)
}

// A recording is eligible only while all its descendants and transforms are
// fixed. Keep the original layers for inspection, since they supply the bounds.
export function displayList(layers: Layer[], maxRecordings: number) {
  const plans = new WeakMap<Layer[], (frame: number) => Item[]>()
  const candidates: { run: Recording, weight: number }[] = []
  const chosen = new Set<Recording>()

  function plan(list: Layer[], fixed: boolean): number {
    const items: Item[] = []
    let weight = 0
    let run: Recording | undefined
    let total = 0
    let allStatic = true
    function flush() {
      if (!run) return
      if (weight >= 16) {
        candidates.push({ run, weight })
        items.push(run)
      } else items.push(...run.layers)
      run = undefined
      weight = 0
    }
    for (const layer of list) {
      const stable = fixed && layer.type !== 'video' && !animated(layer)
      const cost = layer.type === 'group' ? plan(layer.children, stable) : layer.type === 'text' ? 6 : 1
      if (!stable || !cost || layer.start || layer.duration !== undefined) allStatic = false
      total += cost
      if (!stable || !cost) {
        flush()
        items.push(layer)
        continue
      }
      if (run && (run.start !== layer.start || run.duration !== layer.duration)) flush()
      run ??= { type: 'recording', layers: [], start: layer.start, duration: layer.duration }
      run.layers.push(layer)
      weight += cost
    }
    flush()
    const timed = items.length >= 32 && items.some(item => item.start || item.duration !== undefined)
    if (timed || items.some(item => item.type === 'recording')) {
      let from = 0, until = 0
      let active: Item[]
      plans.set(list, frame => {
        if (frame >= from && frame < until) return active
        from = 0
        until = Infinity
        active = []
        for (const item of items) {
          const start = item.start ?? 0
          const end = start + (item.duration ?? Infinity)
          if (frame < start) until = Math.min(until, start)
          else if (frame >= end) from = Math.max(from, end)
          else {
            from = Math.max(from, start)
            until = Math.min(until, end)
            if (item.type === 'recording' && !chosen.has(item)) {
              for (const layer of item.layers) active.push(layer)
            } else active.push(item)
          }
        }
        return active
      })
    }
    return allStatic ? total : 0
  }

  plan(layers, true)
  candidates.sort((a, b) => b.weight - a.weight)
  for (const { run } of candidates.slice(0, maxRecordings)) chosen.add(run)
  return (list: Layer[], frame: number) => plans.get(list)?.(frame) ?? list
}
