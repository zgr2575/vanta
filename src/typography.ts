import type { SKRSContext2D } from '@napi-rs/canvas'
import type { Label } from './types.js'

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

// Keep explicit newlines. A long URL or a sentence without spaces can break
// between graphemes, but never in the middle of an emoji or combining mark.
function wrap(paragraph: string, width: number, measure: (line: string) => number) {
  if (measure(paragraph) <= width) return [paragraph]
  const lines: string[] = []
  let line = ''
  for (const word of paragraph.trim().split(/\s+/)) {
    const next = line ? line + ' ' + word : word
    if (measure(next) <= width) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = word
    if (measure(word) <= width) continue
    line = ''
    for (const { segment } of graphemes.segment(word)) {
      if (line && measure(line + segment) > width) {
        lines.push(line)
        line = ''
      }
      line += segment
    }
  }
  lines.push(line)
  return lines
}

function direction(line: string) {
  const first = line.match(/\p{Letter}/u)?.[0] ?? ''
  return /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u.test(first) ? 'rtl' : 'ltr'
}

interface Layout {
  lines: { text: string, direction: 'ltr' | 'rtl' }[]
  width: number
  height: number
  lineHeight: number
}

export function createTypesetter(fonts: Map<string, string>) {
  // Keep only the last measurement per layer so animated sizes stay bounded.
  const cache = new WeakMap<Label, { size: number, limit?: number, layout: Layout }>()

  return (ctx: SKRSContext2D, label: Label, size: number, limit?: number): Layout => {
    const family = label.fontFamily ?? 'sans-serif'
    ctx.font = `${label.fontWeight ?? 400} ${size}px ${fonts.get(family) ?? family}`
    ctx.textAlign = label.align ?? 'left'
    ctx.textBaseline = 'middle'
    const cached = cache.get(label)
    if (cached && cached.size === size && cached.limit === limit) return cached.layout

    const measure = (text: string) => ctx.measureText(text).width
    const rows = label.text.split(/\r\n?|\n/).flatMap(line =>
      label.wrap && limit !== undefined ? wrap(line, limit, measure) : [line],
    )
    const lines: Layout['lines'] = rows.map(text => ({ text, direction: direction(text) }))
    const lineHeight = label.lineHeight ?? size * 1.2
    const width = rows.reduce((max, line) => Math.max(max, measure(line)), 0)
    const layout = { lines, width, height: lines.length * lineHeight, lineHeight }
    cache.set(label, { size, limit, layout })
    return layout
  }
}
