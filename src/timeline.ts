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
  // The first frame is always drawn. Track the first frame that might
  // repeat so a full-range animation can finish the schedule on its own.
  let covered = first + 1
  function mark(from: number, until = from + 1) {
    if (until <= covered || from >= limit || from >= until) return
    until = Math.min(limit, until)
    if (from <= covered) {
      covered = until
      if (covered >= limit) return
      while (spans.length && spans[spans.length - 1][0] <= covered) {
        covered = Math.max(covered, spans.pop()![1])
      }
      return
    }
    // Consecutive keys usually extend a single span. Only inspect the
    // last span here, leaving out-of-order cuts for one final sort.
    const last = spans[spans.length - 1]
    if (last && last[0] <= until && from <= last[1]) {
      last[0] = Math.min(from, last[0])
      last[1] = Math.max(until, last[1])
    } else spans.push([from, until])
  }
  for (const { layer, start, end } of timeline(project.layers, 0, project.duration)) {
    if (covered >= limit) return []
    if (end < covered || start >= limit) continue
    if (layer.type === 'video') {
      mark(start, end + 1)
      continue
    }
    mark(end)
    mark(start)
    const stop = Math.min(end, limit)
    for (const value of Object.values(layer)) {
      if (covered >= stop) break
      if (!value || typeof value !== 'object' || !('keyframes' in value)) continue
      const { keyframes, ease } = value as Exclude<Scalar, number>
      // Seek to the first pair intersecting the requested range.
      let i = 1
      let high = keyframes.length
      if (i < high && start + keyframes[i][0] < covered) {
        while (i < high) {
          const mid = (i + high) >>> 1
          if (start + keyframes[mid][0] < covered) i = mid + 1
          else high = mid
        }
      }
      for (; i < keyframes.length && covered < stop; i++) {
        const [from, a] = keyframes[i - 1]
        if (start + from + 1 >= stop) break
        const [to, b] = keyframes[i]
        if (a === b) continue
        if (ease === 'step') {
          if (start + to < end) mark(start + to)
        } else {
          mark(start + from + 1, Math.min(start + to + 1, end))
        }
      }
    }
  }
  if (covered >= limit) return []
  spans.sort((a, b) => a[0] - b[0])
  const result: FrameRun[] = []
  let frame = covered - 1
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
