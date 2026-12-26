import type { Group, Label, Layer, Project } from './types.js'
import { tween } from './time.js'

export type Plugin = (project: Project) => Project

/** Plugins run in the authoring process, before the project goes to workers. */
export function defineProject(project: Project, ...plugins: Plugin[]): Project {
  return plugins.reduce((current, plugin) => plugin(current), project)
}

export function sequence(id: string, start: number, duration: number, ...children: Layer[]): Group {
  return { id, type: 'group', start, duration, children }
}

/** The incoming scene is painted over the outgoing one during the overlap. */
export function crossfade(scenes: Group[], frames: number): Group[] {
  let start = 0
  return scenes.map((scene, index) => {
    if (!scene.duration || !Number.isInteger(frames) || frames < 1 || frames >= scene.duration) {
      throw new RangeError('The overlap must be shorter than each scene')
    }
    const layer = { ...scene, start }
    start += scene.duration - frames
    if (!index) return layer
    return { ...sequence(scene.id + '-fade', layer.start, scene.duration, { ...scene, start: 0 }),
      opacity: tween(0, 1, frames, 'linear') }
  })
}

function seconds(time: string) {
  return time.replace(',', '.').split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
}

/** Read plain-text SRT or WebVTT cues. Preserve authored line breaks. */
export function captions(source: string, fps: number, style: Omit<Label, 'text' | 'type' | 'start' | 'duration'>): Label[] {
  const layers: Label[] = []
  for (const block of source.replace(/\r/g, '').trim().split(/\n[ \t]*\n/)) {
    const lines = block.split('\n')
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0])) continue
    const at = lines[0].includes('-->') ? 0 : 1
    const match = /^(\d+:\d\d(?::\d\d)?[.,]\d{3})\s+-->\s+(\d+:\d\d(?::\d\d)?[.,]\d{3})(?:\s|$)/.exec(lines[at])
    if (!match || lines.length <= at + 1) throw new Error(`Invalid caption cue: ${lines[0]}`)
    const start = Math.round(seconds(match[1]) * fps)
    const duration = Math.round(seconds(match[2]) * fps) - start
    if (duration <= 0) throw new Error(`Caption must last at least one frame: ${lines[at]}`)
    layers.push({ ...style, type: 'text', id: `${style.id}-${layers.length}`, start, duration,
      text: lines.slice(at + 1).join('\n') })
  }
  return layers
}
