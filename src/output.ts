import type { Layer, Project, Scalar, Track } from './types.js'

export interface OutputOptions {
  /** Scale the design at rasterization time. Mutually exclusive with height. */
  scale?: number
  height?: number
  /** The source rate or a whole multiple up to 240 fps. */
  fps?: number
  draft?: boolean
}

function retime<T extends Layer | Track>(item: T, multiple: number): T {
  const copy = { ...item }
  if (item.start != null) copy.start = item.start * multiple
  if (item.duration != null) copy.duration = item.duration * multiple
  if ('type' in item) {
    for (const [key, value] of Object.entries(item)) {
      if (!value || typeof value !== 'object' || !('keyframes' in value)) continue
      const curve = value as Exclude<Scalar, number>
      Reflect.set(copy, key, { ...curve, keyframes: curve.keyframes.map(([at, n]) => [at * multiple, n]) })
    }
  }
  return copy
}

/** Resize geometry before Skia paints, leaving line wrapping in design pixels. */
export function outputProject(project: Project, options: OutputOptions = {}): Project {
  const { draft, scale, height, fps = project.fps } = options
  if ([!!draft, height !== undefined, scale !== undefined].filter(Boolean).length > 1) {
    throw new Error('Choose only one of --draft, --height or --scale')
  }
  if (height !== undefined && (!Number.isInteger(height) || height < 2 || height % 2 !== 0)) {
    throw new RangeError('Output height must be an even positive integer')
  }
  const factor = draft ? 0.5 : scale ?? (height === undefined ? 1 : height / project.height)
  const multiple = Math.round(fps / project.fps)
  if (multiple < 1 || !Number.isFinite(fps) || fps > 240 || Math.abs(fps - multiple * project.fps) > 1e-8 ||
      project.duration * multiple > 2147483647) {
    throw new RangeError('Output fps must be a whole multiple of the project rate, up to 240 fps')
  }
  if (factor === 1 && multiple === 1) return project
  const even = (size: number) => 2 * Math.ceil(size * factor / 2 - 1e-9)
  const w = factor === 1 ? project.width : even(project.width)
  const h = height ?? (factor === 1 ? project.height : even(project.height))
  if (!Number.isFinite(factor) || factor <= 0 || Math.min(w, h) < 1 || Math.max(w, h) > 16384) {
    throw new RangeError('Scaled dimensions must be in the range 1 to 16384')
  }
  const ids = new Set<string>()
  function map(layer: Layer): Layer {
    ids.add(layer.id)
    const next = multiple === 1 ? layer : retime(layer, multiple)
    if (next.type === 'group' || next.type === 'path' || next.type === 'ellipse' || next.type === 'rect') {
      // Canvas shadow lengths are device pixels, unlike the shape itself.
      const s = next.shadow
      const shadow = !s ? {} : { shadow: { ...s, x: (s.x ?? 0) * factor, y: (s.y ?? 0) * factor, blur: (s.blur ?? 0) * factor } }
      if (next.type === 'group') return { ...next, ...shadow, children: next.children.map(map) }
      return { ...next, ...shadow }
    }
    if (draft && next.type === 'video' && !next.decodeSize) return { ...next, decodeSize: 'display' }
    return next
  }
  const children = project.layers.map(map)
  let id = 'vanta-output'
  while (ids.has(id)) id += '-'
  return {
    ...project, width: w, height: h, fps, duration: project.duration * multiple,
    ...(project.audio && { audio: project.audio.map(t => retime(t, multiple)) }),
    layers: factor === 1 ? children : [{
      type: 'group', id, width: project.width, height: project.height,
      x: (w - project.width) / 2, y: (h - project.height) / 2,
      scale: factor, children,
    }],
  }
}

export function draft(project: Project): Project {
  return outputProject(project, { draft: true })
}
