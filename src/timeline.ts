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

// Mark the frames that could differ from the previous one. Store spans instead
// of expanding a long animation into a frame-sized array.
export function* frameRuns(project: Project, first: number, limit: number) {
  const spans: [number, number][] = []
  function mark(from: number, until = from + 1) {
    if (from < limit && until > first) spans.push([Math.max(first, from), Math.min(limit, until)])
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
  let frame = first
  for (const [from, until] of spans) {
    for (let next = Math.max(frame + 1, from); next < until; next++) {
      yield { frame, repeat: next - frame }
      frame = next
    }
  }
  yield { frame, repeat: limit - frame }
}
