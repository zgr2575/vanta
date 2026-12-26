import type { Layer, Project, Scalar } from './types.js'

/** Nested offsets are relative. A child's out point is clipped by every ancestor. */
export function* timeline(layers: Layer[], offset: number, limit: number):
  Generator<{ layer: Layer, start: number, end: number }> {
  for (const layer of layers) {
    const start = offset + (layer.start ?? 0)
    const end = layer.duration == null ? limit : Math.min(limit, start + layer.duration)
    if (end <= start) continue
    yield { layer, start, end }
    if (layer.type === 'group') yield* timeline(layer.children, start, end)
  }
}

export interface FrameRun {
  frame: number
  repeat: number
}

// Mark frames that could differ from the previous one, then keep only the
// gaps. A continuous animation doesn't allocate an entry for every frame.
export function holds(project: Project, first: number, limit: number) {
  const spans: [number, number][] = []
  function mark(from: number, until = from + 1) {
    if (from < until && from < limit && until > first) spans.push([Math.max(first, from), Math.min(limit, until)])
  }
  for (const { layer, start, end } of timeline(project.layers, 0, project.duration)) {
    if (end <= first || start >= limit) continue
    mark(start)
    mark(end)
    if (layer.type === 'video') mark(start, end)
    for (const value of Object.values(layer)) {
      if (!value || typeof value !== 'object' || !('keyframes' in value)) continue
      const { keyframes, ease } = value as Exclude<Scalar, number>
      for (let i = 1; i < keyframes.length; i++) {
        const [from, a] = keyframes[i - 1]
        const [to, b] = keyframes[i]
        if (a === b || start + from >= end) continue
        if (ease === 'step') {
          if (start + to < end) mark(start + to)
        } else {
          mark(start + from + 1, Math.min(start + to + 1, end))
        }
      }
    }
  }
  spans.sort((a, b) => a[0] - b[0])
  const result: FrameRun[] = []
  let frame = first
  for (const [from, until] of spans) {
    if (from > frame + 1) result.push({ frame, repeat: from - frame })
    frame = Math.max(frame, until - 1)
  }
  if (limit > frame + 1) result.push({ frame, repeat: limit - frame })
  return result
}

export function* frameRuns(project: Project, first: number, limit: number, stills = holds(project, first, limit)) {
  let frame = first
  for (const still of stills) {
    while (frame < still.frame) yield { frame: frame++, repeat: 1 }
    yield still
    frame += still.repeat
  }
  while (frame < limit) yield { frame: frame++, repeat: 1 }
}
