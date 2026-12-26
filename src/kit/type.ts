// Adapted under MIT. See THIRD-PARTY-NOTICES.txt.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas'
import { cubicBezier, type Easing } from '../motion-design.js'
import { spring } from '../time.js'
import type { Group, Label, Layer, Scalar, Shape } from '../types.js'

export interface TypeStyle {
  /** Pixels. */
  fontSize: number
  fontFamily?: string
  /** File behind a project font. Needed to measure any font that is not installed on the system. */
  fontFile?: string | URL
  fontWeight?: number
  color?: string
  /** Pixels between lines. Default 1.2 × fontSize. */
  lineHeight?: number
  /** Extra space between letters, in em. Ignored where splitting letters would break the script. */
  tracking?: number
}
export interface TypePlacement {
  /** Prefix for every layer inside. Keep it stable between edits. */
  id: string
  x?: number
  y?: number
  /** When the group enters its parent. Every other time is relative to this. */
  start?: number
  duration?: number
}
export type TypeAlign = 'left' | 'center' | 'right'

const curve = {
  out: cubicBezier(0.16, 1, 0.3, 1),
  soft: cubicBezier(0.22, 1, 0.36, 1),
  inOut: cubicBezier(0.87, 0, 0.13, 1),
  in: cubicBezier(0.7, 0, 0.84, 0),
}
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const round = (n: number) => Math.round(n * 1000) / 1000 || 0
/** Delays compress, so a long line accelerates into place. */
const stagger = (i: number, gap: number) => gap * i ** 0.82
const noise = (seed: number) => {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return n - Math.floor(n)
}

function need(ok: boolean, message: string): asserts ok {
  if (!ok) throw new RangeError(message)
}
function frames(value: number, name: string, min = 0) {
  need(Number.isSafeInteger(value) && value >= min, `${name} must be a whole number of at least ${min}`)
}
function clock(value: number, name: string) {
  need(Number.isFinite(value) && value >= 0, `${name} must be finite and at least 0`)
}

/** One value per frame through `last`, without the interior of holds. */
function bake(last: number, fn: (frame: number) => number, step = false): Scalar {
  const values = Array.from({ length: last + 1 }, (_, f) => round(fn(f)))
  const keyframes = values.map((v, f): [number, number] => [f, v]).filter(([f, v]) =>
    !f || v !== values[f - 1] || (!step && f < last && v !== values[f + 1]))
  if (keyframes.length === 1) return keyframes[0][1]
  return step ? { keyframes, ease: 'step' } : { keyframes }
}

const shift = (v: Scalar, by: number): Scalar => typeof v === 'number' ? round(v + by)
  : { ...v, keyframes: v.keyframes.map(([f, n]) => [f, round(n + by)]) }

// --- Measuring -------------------------------------------------------------

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const split = (text: string) => Array.from(graphemes.segment(text), s => s.segment)
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u
// Letters in these scripts join, reorder or run right to left. They only move as whole words.
const WHOLE = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}]/u
// Written without spaces between words.
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const rightward = (text: string) => !RTL.test(text.match(/\p{Letter}/u)?.[0] ?? '')
const bare = (word: string) => word.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '')

let context: SKRSContext2D | undefined
const files = new Map<string, string>()

function registered(file: string | URL) {
  const key = String(file)
  let alias = files.get(key)
  if (alias) return alias
  const bytes = readFileSync(file)
  // The name prepare() uses, so the file is registered once per process.
  alias = 'Vanta' + createHash('sha256').update(bytes).digest('hex')
  need(GlobalFonts.has(alias) || !!GlobalFonts.register(bytes, alias), `Cannot load font "${key}"`)
  files.set(key, alias)
  return alias
}

function ruler(style: TypeStyle) {
  const { fontSize: size, fontWeight = 400, lineHeight = size * 1.2, tracking = 0, color = '#fff' } = style
  need(size > 0 && size < Infinity, 'fontSize must be positive and finite')
  need(lineHeight > 0 && lineHeight < Infinity, 'lineHeight must be positive and finite')
  need(Number.isFinite(tracking), 'tracking must be finite')
  const ctx = context ??= createCanvas(1, 1).getContext('2d')
  const font = `${fontWeight} ${size}px ${style.fontFile ? registered(style.fontFile) : style.fontFamily ?? 'sans-serif'}`
  function measure(text: string, baseline: 'middle' | 'alphabetic' = 'middle') {
    ctx.lang = 'en'
    ctx.font = font
    ctx.textBaseline = baseline
    ctx.direction = rightward(text) ? 'ltr' : 'rtl'
    ctx.textAlign = 'left'
    return ctx.measureText(text)
  }
  const space = tracking * size
  const width = (text: string) =>
    measure(text).width + (space && !WHOLE.test(text) ? space * split(text).length : 0)
  /** Room a mask needs around a line box: accents, emoji, swashes and italic overhang. */
  function bleed(texts: string[]) {
    let x = size * 0.06, y = size * 0.04
    for (const text of texts) {
      const m = measure(text)
      x = Math.max(x, m.actualBoundingBoxLeft + 1, m.actualBoundingBoxRight - m.width + 1)
      y = Math.max(y, m.actualBoundingBoxAscent - lineHeight / 2 + 1, m.actualBoundingBoxDescent - lineHeight / 2 + 1)
    }
    return { x: Math.ceil(x), y: Math.ceil(y) }
  }
  const label = (id: string, text: string, x: number, y: number, ink = color): Label => ({
    id, type: 'text', text, x: round(x), y: round(y), color: ink, fontSize: size, fontWeight, lineHeight,
    ...(style.fontFamily && { fontFamily: style.fontFamily }),
  })
  return { size, lineHeight, color, space, measure, width, bleed, label }
}
type Ruler = ReturnType<typeof ruler>

interface Token { text: string, start: number, end: number, x: number, width: number }
interface Line { text: string, start: number, x: number, y: number, width: number, ltr: boolean, tokens: Token[] }

function tokenize(text: string, offset = 0) {
  const tokens: { text: string, start: number }[] = []
  for (const { 0: chunk, index } of text.matchAll(/\S+/g)) {
    if (!DENSE.test(chunk)) {
      tokens.push({ text: chunk, start: offset + index })
      continue
    }
    let first = true
    for (const { segment, index: at, isWordLike } of words.segment(chunk)) {
      // Closing punctuation stays with its word; an opening bracket joins the next one.
      const last = tokens[tokens.length - 1]
      if (!first && (!isWordLike && !/^\p{Ps}|^\p{Pi}/u.test(segment) || /^[\p{Ps}\p{Pi}]+$/u.test(last.text))) last.text += segment
      else tokens.push({ text: segment, start: offset + index + at })
      first = false
    }
  }
  return tokens
}

function place(line: Line, m: Ruler) {
  const { tokens, text, start } = line
  if (!RTL.test(text)) {
    // Prefix widths keep the kerning a whole line would have.
    for (const t of tokens) t.x = m.width(text.slice(0, t.end - start)) - t.width
    return
  }
  // Order runs by the line's direction and words by their own. Numbers follow what precedes them.
  const runs: { ltr: boolean, tokens: Token[] }[] = []
  for (const t of tokens) {
    const ltr = /\p{Letter}/u.test(t.text) ? rightward(t.text) : runs[runs.length - 1]?.ltr ?? line.ltr
    if (runs[runs.length - 1]?.ltr === ltr) runs[runs.length - 1].tokens.push(t)
    else runs.push({ ltr, tokens: [t] })
  }
  if (!line.ltr) runs.reverse()
  let x = 0
  const gap = m.width(' ')
  for (const run of runs) for (const t of run.ltr ? run.tokens : run.tokens.toReversed()) {
    t.x = x
    x += t.width + gap
  }
  line.width = Math.max(0, x - gap)
}

function compose(source: string, m: Ruler, limit?: number, align?: TypeAlign) {
  const text = source.replace(/\r\n?/g, '\n')
  need(/\S/.test(text), 'text must not be empty')
  need(limit === undefined || (limit > 0 && limit < Infinity), 'width must be positive and finite')
  const lines: Line[] = []
  let offset = 0
  for (const paragraph of text.split('\n')) {
    let tokens: { text: string, start: number }[] = []
    const flush = () => {
      const start = tokens[0]?.start ?? offset
      const last = tokens[tokens.length - 1]
      const slice = last ? text.slice(start, last.start + last.text.length) : ''
      const line: Line = {
        text: slice, start, x: 0, y: lines.length * m.lineHeight, width: slice ? m.width(slice) : 0, ltr: rightward(paragraph),
        tokens: tokens.map(t => ({ ...t, end: t.start + t.text.length, x: 0, width: m.width(t.text) })),
      }
      place(line, m)
      lines.push(line)
      tokens = []
    }
    for (const token of tokenize(paragraph, offset)) {
      // A word wider than the column breaks between graphemes.
      const parts = [token]
      if (limit !== undefined && m.width(token.text) > limit) {
        parts.length = 0
        for (const g of split(token.text)) {
          const last = parts[parts.length - 1]
          if (last && m.width(last.text + g) <= limit) last.text += g
          else parts.push({ text: g, start: last ? last.start + last.text.length : token.start })
        }
      }
      for (const part of parts) {
        if (limit !== undefined && tokens.length
          && m.width(text.slice(tokens[0].start, part.start + part.text.length)) > limit) flush()
        tokens.push(part)
      }
    }
    flush()
    offset += paragraph.length + 1
  }
  const width = limit ?? Math.max(...lines.map(l => l.width))
  const side = align ?? (lines.find(l => l.text)!.ltr ? 'left' : 'right')
  for (const line of lines) {
    line.x = (width - line.width) * (side === 'left' ? 0 : side === 'right' ? 1 : 0.5)
  }
  return { text, lines, width, height: lines.length * m.lineHeight }
}
type Composition = ReturnType<typeof compose>

/** Every run of tokens that reads as `phrase`, ignoring case and punctuation. */
function find(tokens: Token[], phrase: string) {
  const target = tokenize(phrase).map(t => bare(t.text)).filter(Boolean)
  const list = tokens.filter(t => bare(t.text))
  const found: Token[][] = []
  for (let i = 0; target.length && i + target.length <= list.length; i++) {
    if (target.every((word, j) => bare(list[i + j].text) === word)) found.push(list.slice(i, i + target.length))
  }
  need(found.length > 0, `"${phrase}" is not a run of whole words in the text`)
  return found
}

function group(p: TypePlacement, width: number, height: number, children: Layer[]): Group {
  need(!!p.id, 'id must not be empty')
  const { id, x = 0, y = 0, start, duration } = p
  if (start !== undefined) frames(start, 'start')
  if (duration !== undefined) frames(duration, 'duration', 1)
  return {
    id, type: 'group', x, y, width: round(width), height: round(height), children,
    ...(start !== undefined && { start }), ...(duration !== undefined && { duration }),
  }
}

export interface TypeBox { text: string, x: number, y: number, width: number, height: number }
export interface MeasuredType {
  width: number
  height: number
  lines: (TypeBox & { baseline: number })[]
  words: TypeBox[]
  /** Letters, with the box of the drawn shape. A word that cannot be split is one entry. */
  letters: (TypeBox & { ink: Omit<TypeBox, 'text'> })[]
}

/** Lay out text exactly as the builders do. Use it to land objects on words, letters or a full stop. */
export function measureType(text: string, style: TypeStyle, width?: number, align?: TypeAlign): MeasuredType {
  const m = ruler(style)
  const c = compose(text, m, width, align)
  const drop = m.measure('x', 'alphabetic').actualBoundingBoxAscent - m.measure('x').actualBoundingBoxAscent
  const height = m.lineHeight
  return {
    width: c.width, height: c.height,
    lines: c.lines.map(l => ({ text: l.text, x: l.x, y: l.y, width: l.width, height, baseline: l.y + height / 2 + drop })),
    words: c.lines.flatMap(l => l.tokens.map(t => ({ text: t.text, x: l.x + t.x, y: l.y, width: t.width, height }))),
    letters: c.lines.flatMap(l => l.tokens.flatMap(t => letters(t.text, m).map(g => {
      const x = l.x + t.x + g.x
      const box = m.measure(g.text)
      return {
        text: g.text, x, y: l.y, width: box.width, height,
        ink: {
          x: x - box.actualBoundingBoxLeft, y: l.y + height / 2 - box.actualBoundingBoxAscent,
          width: box.actualBoundingBoxLeft + box.actualBoundingBoxRight,
          height: box.actualBoundingBoxAscent + box.actualBoundingBoxDescent,
        },
      }
    }))),
  }
}

/** Letters at their kerned positions inside a word. */
function letters(text: string, m: Ruler) {
  if (WHOLE.test(text)) return [{ text, x: 0 }]
  let prefix = ''
  return split(text).map(g => ({ text: g, x: m.width(prefix += g) - m.width(g) }))
}

/** A comfortable time on screen: about 3.3 words a second plus a beat to find the line. */
export function readingFrames(text: string, fps: number): number {
  need(fps > 0 && fps < Infinity, 'fps must be positive and finite')
  let count = 0
  for (const { segment, isWordLike } of words.segment(text)) if (isWordLike) count += Math.max(1, split(segment).length / 9)
  return Math.ceil(fps * (0.4 + count * 0.3))
}

// --- Lines that arrive -----------------------------------------------------

export interface TextMarker {
  /** Whole words to mark. Every occurrence is marked, across line breaks. */
  text: string
  /** First frame of the sweep. The words must have landed. */
  at: number
  /** Default 14. */
  frames?: number
  /** Default 'highlight', which sits behind the words. */
  kind?: 'highlight' | 'underline' | 'strike'
  /** Default #FFE45C. */
  color?: string
  /** Highlight only. Recolors the letters exactly where the marker covers them. */
  textColor?: string
}

export interface KineticTextOptions extends TypeStyle, TypePlacement {
  text: string
  /** Wrap to this width. Also the box used by `align`. */
  width?: number
  /** Defaults to the reading direction. */
  align?: TypeAlign
  /** Default 'word'. Use 'letter' for one big word and 'line' for long copy. */
  by?: 'letter' | 'word' | 'line'
  /** rise: out of a mask. scale: toward the lens. drop: from above on a spring. slide: the line as one. */
  arrive?: 'rise' | 'scale' | 'drop' | 'slide' | 'fade' | 'cut'
  /** First arrival. Default 0. */
  at?: number
  /** Frames between units before compression. */
  gap?: number
  /** Frames each unit takes. */
  frames?: number
  /** Exact arrival of each unit, for example on beats. Replaces `at` and `gap`. */
  times?: number[]
  /** First frame of the exit. It must leave the finished line on screen. */
  leaveAt?: number
  /** Default 'cut' when leaveAt is set. */
  leave?: 'cut' | 'rise' | 'fall' | 'scale' | 'fade'
  leaveFrames?: number
  /** Words or phrases in accentColor. Trailing punctuation keeps the line's color. */
  accent?: string[]
  accentColor?: string
  /** Units arrive in this color and settle to their own. */
  born?: string
  settle?: number
  markers?: TextMarker[]
  /** Only `drop` depends on it. Default 30. */
  fps?: number
}

interface Piece { text: string, x: number, color: string, plain?: boolean }
interface Unit { x: number, width: number, line: Line, pieces: Piece[], tokens: Token[] }

function plan(o: KineticTextOptions) {
  const m = ruler(o)
  const c = compose(o.text, m, o.width, o.align)
  const { by = 'word', arrive = 'rise', at = 0, fps = 30 } = o
  const all = c.lines.flatMap(l => l.tokens)
  const accents = new Set((o.accent ?? []).flatMap(phrase => find(all, phrase).flat()))
  const units: Unit[] = []
  for (const line of c.lines) {
    const runs = line.tokens.map(token => {
      const color = accents.has(token) ? o.accentColor ?? '#FFE45C' : m.color
      const whole = WHOLE.test(token.text)
      const tail = whole || (color === m.color && !o.born) ? '' : token.text.match(/[.,!?:;…。、！？]+$/)?.[0] ?? ''
      const body = token.text.length - tail.length
      let pieces: (Piece & { width: number })[]
      if (!whole && (by === 'letter' || m.space)) {
        let end = 0
        pieces = letters(token.text, m).map(g => {
          end += g.text.length
          return { ...g, width: m.width(g.text), color: end > body ? m.color : color, plain: end > body }
        })
      } else if (tail && body) {
        const w = m.width(tail)
        pieces = [{ text: token.text.slice(0, body), x: 0, width: token.width - w, color },
          { text: tail, x: token.width - w, width: w, color: m.color, plain: true }]
      } else pieces = [{ text: token.text, x: 0, width: token.width, color }]
      return { token, pieces }
    })
    if (by === 'line') {
      if (!runs.length) continue
      const simple = !m.space && !o.born && line.tokens.every(t => !accents.has(t))
      units.push({ line, x: line.x, width: line.width, tokens: line.tokens, pieces: simple
        ? [{ text: line.text, x: 0, color: m.color }]
        : runs.flatMap(r => r.pieces.map(p => ({ ...p, x: r.token.x + p.x }))) })
    } else for (const { token, pieces } of runs) {
      const x = line.x + token.x
      if (by === 'word') units.push({ line, x, width: token.width, pieces, tokens: [token] })
      else for (const p of pieces) units.push({ line, x: x + p.x, width: p.width, pieces: [{ ...p, x: 0 }], tokens: [token] })
    }
  }
  const { gap = by === 'letter' ? 1.6 : by === 'line' ? 6 : 3.5, times } = o
  const span = arrive === 'cut' ? 0 : o.frames ?? (arrive === 'drop' ? Math.round(fps * 0.7) : arrive === 'scale' ? 18 : 14)
  clock(at, 'at')
  clock(gap, 'gap')
  frames(span, 'frames', arrive === 'cut' ? 0 : 1)
  need(fps > 0 && fps < Infinity, 'fps must be positive and finite')
  need(!times || times.length === units.length, `times needs one frame for each of the ${units.length} units`)
  times?.forEach(t => clock(t, 'times'))
  const starts = units.map((_, i) => arrive === 'slide' ? times?.[0] ?? at : times?.[i] ?? at + stagger(i, gap))
  const landed = Math.ceil(Math.max(...starts) + span)
  return { m, c, all, units, arrive, gap, span, starts, landed, fps }
}

/** The frame the last unit of kineticText() lands. Add readingFrames() to choose `leaveAt`. */
export function kineticTextLanded(options: KineticTextOptions): number {
  return plan(options).landed
}

/** A line or paragraph built letter by letter, word by word or line by line. */
export function kineticText(o: KineticTextOptions): Group {
  const { m, c, all, units, arrive, gap, span, starts, landed, fps } = plan(o)
  const { id, leaveAt, leave = 'cut', leaveFrames = 10, born, settle = 14 } = o
  frames(leaveFrames, 'leaveFrames', 1)
  frames(settle, 'settle', 1)
  if (leaveAt !== undefined) {
    frames(leaveAt, 'leaveAt', 1)
    need(leaveAt > landed, `leaveAt is ${leaveAt}, but the text lands at ${landed}`)
  }
  const { size, lineHeight } = m
  const exits = leaveAt !== undefined && leave !== 'cut'
  const pad = m.bleed(units.flatMap(u => u.pieces.map(p => p.text)))
  const mask = lineHeight + 2 * pad.y
  const masked = arrive === 'rise' || (exits && (leave === 'rise' || leave === 'fall'))

  const layers = units.map((u, i): Layer => {
    const start = Math.ceil(starts[i])
    const phase = start - starts[i]
    const out = exits ? leaveAt + stagger(i, gap * 0.5) : Infinity
    const last = Math.ceil(exits ? out - start + leaveFrames : span)
    // Fractional staggers keep their phase, so letters do not pair up on a frame.
    const enter = (f: number, ease: Easing) => span ? ease(clamp((f + phase) / span)) : 1
    const exit = (f: number) => exits ? curve.in(clamp((start + f - out) / leaveFrames)) : 0
    // Wide units tilt less. The same few degrees would lift a long line out of its mask.
    const lift = Math.min(size * 0.25, Math.sin(Math.PI / 30) * u.width / 2)
    const tilt = Math.asin(Math.min(1, lift / (u.width / 2 || 1))) * 180 / Math.PI
    const bounce = (f: number) => f + phase >= span ? 1 : spring((f + phase) / fps)

    const y = bake(last, f => {
      const p = exit(f) * (leave === 'rise' ? -mask : leave === 'fall' ? mask : 0)
      if (arrive === 'rise') return p + (1 - enter(f, curve.out)) * (mask + lift)
      return arrive === 'drop' ? p - (1 - bounce(f)) * size * 0.9 : p
    })
    const x = arrive === 'slide' ? bake(last, f => (enter(f, curve.out) - 1) * size * 0.6) : 0
    const rotation = arrive === 'rise' ? bake(last, f => (1 - enter(f, curve.out)) * tilt) : 0
    const scale = bake(last, f => (arrive === 'scale' ? 0.7 + 0.3 * enter(f, curve.soft) : 1)
      * (leave === 'scale' ? 1 + 0.25 * exit(f) : 1))
    const alpha = (f: number) => (leave === 'scale' || leave === 'fade' ? 1 - exit(f) : 1)
      * (arrive === 'rise' || arrive === 'cut' ? 1
        : arrive === 'drop' ? clamp(3 * bounce(f)) : clamp((arrive === 'fade' ? 1 : 2) * enter(f, curve.out)))
    const opacity = bake(last, alpha)

    const glow = Math.round(span * 0.4)
    const name = `${id}-${i}`
    const labels = u.pieces.flatMap((p, j) => {
      const key = u.pieces.length > 1 ? `${name}-${j}` : name
      const final: Label = { ...m.label(key, p.text, p.x, 0, p.color), ...(opacity !== 1 && { opacity }) }
      if (!born || p.plain) return [final]
      const fresh: Label = {
        ...m.label(key + '-born', p.text, p.x, 0, born), duration: glow + settle + 1,
        opacity: bake(glow + settle, f => alpha(f) * (1 - curve.inOut(clamp((f - glow) / settle)))),
      }
      return [final, fresh]
    })
    const moving = {
      ...(rotation !== 0 && { rotation }), ...(scale !== 1 && { scale }),
    }
    const life = { start, ...(leaveAt !== undefined && { duration: (exits ? Math.ceil(out + leaveFrames) : leaveAt) - start }) }
    const box = (dx: number, dy: number): Layer => labels.length === 1
      ? { ...labels[0], ...moving, x: shift(x, dx + u.pieces[0].x), y: shift(y, dy) }
      : { id: name + '-box', type: 'group', x: shift(x, dx), y: shift(y, dy), width: round(u.width), height: lineHeight, ...moving, children: labels }
    if (!masked) return { ...box(u.x, u.line.y), ...life }
    return {
      id: name + '-mask', type: 'group', clip: true, ...life,
      x: round(u.x - pad.x), y: round(u.line.y - pad.y), width: round(u.width + 2 * pad.x), height: round(mask),
      children: [box(pad.x, pad.y)],
    }
  })

  const behind: Layer[] = [], front: Layer[] = []
  for (const [k, marker] of (o.markers ?? []).entries()) {
    const { at, frames: sweep = 14, kind = 'highlight', color = '#FFE45C', textColor } = marker
    frames(at, 'marker.at')
    frames(sweep, 'marker.frames', 1)
    need(!textColor || kind === 'highlight', 'textColor needs a highlight marker')
    for (const [n, run] of find(all, marker.text).entries()) {
      const covered = new Set(run)
      const ready = Math.max(...units.map((u, i) => u.tokens.some(t => covered.has(t)) ? starts[i] + span : 0))
      need(at >= ready, `Marker on "${marker.text}" starts at ${at}, before its words land at ${Math.ceil(ready)}`)
      const wipe = exits ? leaveFrames : 0
      need(leaveAt === undefined || at + sweep + wipe <= leaveAt, `Marker on "${marker.text}" does not finish before the exit`)
      const bars = c.lines.flatMap(line => {
        const tokens = line.tokens.filter(t => covered.has(t))
        if (!tokens.length) return []
        const left = Math.min(...tokens.map(t => t.x))
        return [{ line, tokens, x: line.x + left, width: Math.max(...tokens.map(t => t.x + t.width)) - left - m.space }]
      })
      const total = bars.reduce((sum, b) => sum + b.width, 0)
      const drop = m.measure('x', 'alphabetic').actualBoundingBoxAscent - m.measure('x').actualBoundingBoxAscent
      const baseline = lineHeight / 2 + drop
      let done = 0
      for (const [j, bar] of bars.entries()) {
        const from = done, share = bar.width / total
        done += share
        const thick = kind === 'highlight' ? Math.min(lineHeight, size * 1.12) : Math.max(1, size * 0.07)
        const side = kind === 'highlight' ? size * 0.12 : 0
        const w = bar.width + 2 * side
        const top = kind === 'highlight' ? (lineHeight - thick) / 2
          : kind === 'underline' ? baseline + size * 0.1 : baseline - m.measure('x', 'alphabetic').actualBoundingBoxAscent / 2 - thick / 2
        const last = leaveAt === undefined ? sweep : leaveAt - at
        const grown = (f: number) => clamp((curve.inOut(clamp(f / sweep)) - from) / share)
        const gone = (f: number) => wipe ? curve.inOut(clamp((f - last + wipe) / wipe)) : 0
        const width = bake(last, f => w * Math.max(0, grown(f) - gone(f)))
        // In reading direction: sweep in from the first letter, wipe out after the last.
        const x = bake(last, f => bar.x - side + w * (bar.line.ltr ? gone(f) : 1 - grown(f)))
        const key = `${id}-mark${k}-${n}-${j}`
        const life = { start: at, ...(leaveAt !== undefined && { duration: last }) }
        const rect: Shape = {
          id: key, type: 'rect', fill: color, x, y: round(bar.line.y + top), width, height: round(thick),
          radius: round(kind === 'highlight' ? size * 0.06 : thick / 2), ...life,
        }
        // A recolored highlight covers the original letters, so none of their edges show around the new ones.
        ;(kind === 'highlight' && !textColor ? behind : front).push(rect)
        if (!textColor) continue
        const texts = m.space ? bar.tokens.flatMap(t => letters(t.text, m).map(g => ({ text: g.text, x: t.x + g.x }))) : bar.tokens
        front.push({
          id: key + '-ink', type: 'group', clip: true, x, y: round(bar.line.y), width, height: lineHeight, ...life,
          children: texts.map((t, q) => ({
            ...m.label(`${key}-ink${q}`, t.text, 0, 0, textColor),
            x: bake(last, f => bar.line.x + t.x - (bar.x - side + w * (bar.line.ltr ? gone(f) : 1 - grown(f)))),
          })),
        })
      }
    }
  }
  return group(o, c.width, c.height, [...behind, ...layers, ...front])
}

// --- One line whose words change -------------------------------------------

/** Text, or a fixed-width space holding a mark. Give the mark's layers unique ids. */
export type LineWord = string | { slot: number, layers: Layer[] }

export interface BuildLineOptions extends TypeStyle, TypePlacement {
  words: LineWord[]
  /** Arrival of each word, in order. Default: all at 0. */
  times?: number[]
  /** Replace the word at `index` from frame `at`. */
  swaps?: { at: number, index: number, word: LineWord }[]
  /** Fixed box. Defaults to the widest state of the line. */
  width?: number
  /** Default 'center'. */
  align?: TypeAlign
  /** Default 'cut': the new word rides in with the line. */
  arrive?: 'cut' | 'rise'
  /** Frames for the line to make room. Default 9. */
  frames?: number
  /** Frames a replaced word rolls. Default 10. */
  swapFrames?: number
  roll?: 'up' | 'down'
  /** Color by word index. */
  wordColors?: Record<number, string>
}

/** Critically damped, from rest: most of the travel is early, with a long tail. */
const makeRoom = (p: number) => {
  const x = clamp(p) * 5.37
  return (1 - (1 + x) * Math.exp(-x)) / (1 - 6.37 * Math.exp(-5.37))
}

/** Words join and replace each other while the measured line moves to fit them. */
export function buildLine(o: BuildLineOptions): Group {
  const { words: line, times = line.map(() => 0), swaps = [], align = 'center', arrive = 'cut',
    frames: travel = 9, swapFrames = 10, roll = 'up', wordColors = {} } = o
  const m = ruler(o)
  need(line.length > 0, 'words must not be empty')
  need(times.length === line.length, `times needs one frame for each of the ${line.length} words`)
  times.forEach((t, i) => {
    frames(t, 'times')
    need(!i || t >= times[i - 1], 'times must not decrease')
  })
  frames(travel, 'frames', 1)
  frames(swapFrames, 'swapFrames', 1)
  const check = (word: LineWord) => typeof word === 'string'
    ? need(/\S/.test(word) && !/[\r\n]/.test(word), 'Each word needs text on a single line')
    : need(word.slot > 0 && word.slot < Infinity, 'slot must be positive and finite')
  line.forEach(check)
  const states = line.map((word, i) => [{ at: times[i], word }])
  for (const { at, index, word } of [...swaps].sort((a, b) => a.at - b.at)) {
    frames(at, 'swap.at')
    check(word)
    need(index in states, `No word at index ${index}`)
    const previous = states[index][states[index].length - 1]
    need(at >= previous.at + (states[index].length > 1 || arrive === 'rise' ? swapFrames : 1),
      `The swap at ${at} starts before word ${index} has arrived`)
    states[index].push({ at, word })
  }
  const width = (word: LineWord) => typeof word === 'string' ? m.width(word) : word.slot
  const texts = states.flat().flatMap(s => typeof s.word === 'string' ? [s.word] : [])
  const ltr = rightward(line.filter(w => typeof w === 'string').join(' '))
  const space = m.width(' ')
  const events = [...new Set(states.flat().map(s => s.at))].sort((a, b) => a - b)
  const targets = events.map(at => {
    const shown = states.flatMap((s, i) => s[0].at <= at ? [{ i, width: width(s.findLast(v => v.at <= at)!.word) }] : [])
    const total = shown.reduce((sum, w) => sum + w.width, 0) + space * (shown.length - 1)
    let x = 0
    const left: number[] = []
    for (const w of ltr ? shown : shown.reverse()) {
      left[w.i] = x
      x += w.width + space
    }
    return { total, left }
  })
  const widest = Math.max(...targets.map(t => t.total))
  const box = o.width ?? widest
  need(widest <= box + 0.01, `The line needs ${Math.ceil(widest)} px but width is ${box}`)
  const anchor = align === 'left' ? 0 : align === 'right' ? 1 : 0.5

  // Each change starts from wherever the words are, so quick changes never jump.
  const end = events[events.length - 1] + travel
  const paths: number[][] = line.map(() => [])
  let e = -1, goal: number[] = [], offset: number[] = []
  for (let f = 0; f <= end; f++) {
    if (events[e + 1] === f) {
      const next = targets[++e]
      const now = paths.map(p => p[f - 1])
      goal = next.left.map(x => x + (box - next.total) * anchor)
      // A new word rides in beside a neighbor that is already moving.
      const first = goal.findIndex((_, i) => now[i] !== undefined)
      offset = goal.map((x, i) => now[i] !== undefined ? now[i] - x : first < 0 ? 0 : now[first] - goal[first])
    }
    const p = makeRoom((f - events[e]) / travel)
    goal.forEach((x, i) => { paths[i][f] = x + offset[i] * (1 - p) })
  }

  const pad = m.bleed(texts)
  const mask = m.lineHeight + 2 * pad.y
  const sign = roll === 'up' ? 1 : -1
  const children = states.flatMap((list, i) => list.map(({ at, word }, k): Layer => {
    const next = list[k + 1]?.at
    const duration = next === undefined ? undefined : next + swapFrames - at
    const x = bake(Math.max(0, Math.min(end, duration === undefined ? end : at + duration) - at), f => paths[i][at + f] - pad.x)
    const enters = k > 0 || arrive === 'rise'
    const y = bake(duration ?? (enters ? swapFrames : 0), f => {
      const p = clamp(f / swapFrames)
      const inward = enters ? 1 - (k ? curve.inOut(p) : curve.out(p)) : 0
      const outward = next === undefined ? 0 : curve.inOut(clamp((at + f - next) / swapFrames))
      return pad.y + sign * mask * (inward - outward)
    })
    const name = `${o.id}-${i}-${k}`
    const child: Layer = typeof word === 'string'
      ? { ...m.label(name, word, pad.x, 0, wordColors[i]), y }
      : { id: name, type: 'group', x: pad.x, y, width: word.slot, height: m.lineHeight, children: word.layers }
    // Tracked text needs a layer for every letter.
    const content: Layer = typeof word === 'string' && m.space && !WHOLE.test(word)
      ? { id: name, type: 'group', x: pad.x, y, width: round(m.width(word)), height: m.lineHeight,
        children: letters(word, m).map((g, j) => m.label(`${name}-${j}`, g.text, g.x, 0, wordColors[i])) }
      : child
    return {
      id: name + '-mask', type: 'group', clip: y !== pad.y, x, y: -pad.y, start: at, ...(duration && { duration }),
      width: round(width(word) + 2 * pad.x), height: round(mask), children: [content],
    }
  }))
  return group(o, box, m.lineHeight, children)
}

// --- Numbers ---------------------------------------------------------------

export interface RollingNumberOptions extends TypeStyle, TypePlacement {
  /** The opening value, then each value and the frame the count toward it begins. */
  from?: number
  to: { at: number, value: number }[]
  /** Frames for each count. Default 40. A later stop may interrupt one. */
  frames?: number
  decimals?: number
  prefix?: string
  suffix?: string
  /** Thousands separator. Default ','. */
  separator?: string
  /** Decimal mark. Default '.'. */
  point?: string
  /** step: whole digits on every frame. roll: moving reels, sharp and masked. */
  mode?: 'step' | 'roll'
  /** Holds the final value's place in the box. Default 'left'. */
  align?: TypeAlign
  /** Defaults to the widest value. */
  width?: number
  ease?: Easing
}

/** A counter with fixed columns, so digits never jitter. The last frame of each count is exact. */
export function rollingNumber(o: RollingNumberOptions): Group {
  const { from = 0, to, frames: span = 40, decimals = 0, prefix = '', suffix = '', separator = ',', point = '.',
    mode = 'step', align = 'left', ease = curve.out, id } = o
  const m = ruler({ ...o, tracking: 0 })
  need(to.length > 0, 'to needs at least one value')
  frames(span, 'frames', 1)
  need(Number.isInteger(decimals) && decimals >= 0 && decimals <= 10, 'decimals must be from 0 to 10')
  const unit = 10 ** decimals
  const whole = (v: number) => {
    // Shift in decimal, not binary: 1.005 must count to 1.01, not 1.00.
    const n = Math.sign(v) * Math.round(Number(`${Math.abs(v).toFixed(12)}e${decimals}`))
    need(Number.isSafeInteger(n), 'Values must be finite and fit a safe integer at this precision')
    return n
  }
  to.forEach(({ at }, i) => {
    frames(at, 'to.at')
    need(!i || at > to[i - 1].at, 'to must be in time order')
  })
  const end = to[to.length - 1].at + span
  const values: number[] = []
  let base = whole(from), goal = base, began = 0, stop = 0
  for (let f = 0; f <= end; f++) {
    if (to[stop]?.at === f) {
      base = values[f - 1] ?? base
      goal = whole(to[stop++].value)
      began = f
    }
    const p = f - began >= span ? 1 : ease((f - began) / span)
    const value = p === 1 ? goal : base + (goal - base) * p
    values.push(mode === 'step' ? Math.round(value) : value)
  }
  const most = Math.max(...values.map(Math.abs))
  const count = Math.max(decimals + 1, String(Math.floor(most)).length)
  const digit = Math.max(...Array.from('0123456789', d => m.width(d)))
  const comma = separator && m.width(separator), dot = m.width(point), minus = m.width('−')
  const lead = prefix && m.width(prefix), tail = suffix && m.width(suffix)
  /** Distance from the left of column k to the right edge of the digits. */
  const reach = (k: number) => (k + 1) * digit + (decimals && k >= decimals ? dot : 0)
    + (k > decimals ? Math.floor((k - decimals) / 3) * Number(comma) : 0)
  const columns = (v: number) => Math.max(decimals + 1, String(Math.floor(Math.abs(v))).length)
  const extent = (v: number) => reach(columns(v) - 1) + Number(lead) + (v < 0 ? minus : 0) + Number(tail)
  const widest = Math.max(...values.map(extent)), final = extent(values[end])
  const box = o.width ?? widest
  need(widest <= box + 0.01, `The number needs ${Math.ceil(widest)} px but width is ${box}`)
  // Pin the right edge. Slack goes where the resting value should sit, while keeping the widest value inside.
  const right = Math.max(widest, box * (align === 'left' ? 0 : align === 'right' ? 1 : 0.5)
    + final * (align === 'left' ? 1 : align === 'right' ? 0 : 0.5)) - Number(tail)
  const { lineHeight } = m
  const children: Layer[] = []

  /** One label for each stretch of frames with the same text. */
  function runs(name: string, text: (f: number) => string, x: (f: number) => number) {
    for (let f = 0; f <= end;) {
      const now = text(f), left = x(f), first = f
      while (++f <= end && text(f) === now && x(f) === left);
      if (now) children.push({
        ...m.label(`${name}-${first}`, now, left, 0), ...(first && { start: first }), ...(f <= end && { duration: f - first }),
      })
    }
  }
  const digitAt = (v: number, k: number) => Math.floor(Math.abs(v) / 10 ** k) % 10
  for (let k = count - 1; k >= 0; k--) {
    const left = right - reach(k)
    const seen = (f: number) => k < columns(values[f])
    if (mode === 'roll') {
      const position = (f: number) => {
        const v = Math.abs(values[f])
        const lower = v % 10 ** k
        // A reel turns only while everything below it rolls over from 9.
        return digitAt(v, k) + (k ? Math.max(0, lower - 10 ** k + 1) : v - Math.floor(v))
      }
      let f = 0
      while (f <= end) {
        // Whole positions are plain labels, turning ones are reels.
        const first = f, on = seen(f), rest = position(f), still = rest % 1 === 0
        while (++f <= end && seen(f) === on && (still ? position(f) === rest : position(f) % 1 !== 0));
        if (!on) continue
        const life = { ...(first && { start: first }), ...(f <= end && { duration: f - first }) }
        const name = `${id}-d${k}-${first}`
        if (still) {
          const d = String(rest)
          children.push({ ...m.label(name, d, left + (digit - m.width(d)) / 2, 0), ...life })
        } else children.push({
          id: name, type: 'group', clip: true, x: round(left), y: 0, width: round(digit), height: lineHeight, ...life,
          children: [{ ...m.label(name + '-reel', '0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0', 0, 0), width: round(digit), align: 'center',
            y: bake(f - first - 1, i => -position(first + i) * lineHeight) }],
        })
      }
    } else runs(`${id}-d${k}`, f => seen(f) ? String(digitAt(values[f], k)) : '',
      f => left + (digit - m.width(String(digitAt(values[f], k)))) / 2)
    if (decimals && k === decimals) runs(`${id}-point`, () => point, () => left + digit)
    else if (separator && k > decimals && (k - decimals) % 3 === 0) {
      runs(`${id}-s${k}`, f => seen(f) ? separator : '', () => left + digit)
    }
  }
  const head = (f: number) => right - reach(columns(values[f]) - 1) - Number(lead)
  if (prefix) runs(`${id}-prefix`, () => prefix, head)
  runs(`${id}-sign`, f => values[f] < 0 && (mode === 'roll' || values[f]) ? '−' : '', f => head(f) - minus)
  if (suffix) runs(`${id}-suffix`, () => suffix, () => right)
  return group(o, box, lineHeight, children)
}

// --- Typing, decoding, tracking and handoff --------------------------------

/** The frame each grapheme appears: uneven, with pauses after spaces and punctuation. Use it for key sounds. */
export function typingFrames(text: string, { at = 0, fps = 30, cps = 17, seed = 3 } = {}): number[] {
  clock(at, 'at')
  need(fps > 0 && fps < Infinity && cps > 0 && cps < Infinity, 'fps and cps must be positive and finite')
  const per = fps / cps
  let time = at
  return split(text.replace(/\r\n?/g, '\n')).map((g, i) => {
    time += per * (1 + (noise(i * 7.3 + seed) - 0.5) * 0.9 + (/^\s$/.test(g) ? 0.6 : /^[,.،。、]$/.test(g) ? 2.5 : 0))
    return Math.ceil(time)
  })
}

export interface TypedTextOptions extends TypeStyle, TypePlacement {
  text: string
  width?: number
  align?: TypeAlign
  at?: number
  /** Default 30. */
  fps?: number
  /** Characters a second before pauses. Default 17. */
  cps?: number
  seed?: number
  /** Default: the text color. false removes it. */
  caret?: string | false
  /** Frames to keep blinking after the last key. Default 90. */
  blinkFrames?: number
  placeholder?: string
  placeholderColor?: string
}

/** Text typed into its final layout, so words never jump to another line. */
export function typedText(o: TypedTextOptions): Group {
  const m = ruler({ ...o, tracking: 0 })
  const c = compose(o.text, m, o.width, o.align)
  const { id, at = 0, fps = 30, caret = m.color, blinkFrames = 90 } = o
  frames(at, 'at')
  frames(blinkFrames, 'blinkFrames')
  const keys = typingFrames(o.text, { at, fps, cps: o.cps, seed: o.seed })
  const children: Layer[] = []
  const stops: [frame: number, x: number, y: number][] = []
  const gap = m.size * 0.04, thick = Math.max(1, m.size * 0.07)
  const origin = c.lines[0]
  const caretX = (line: Line, w: number) => line.ltr ? line.x + w + (w ? gap : 0) : line.x + line.width - w - (w ? gap : 0) - thick
  stops.push([0, caretX(origin, 0), origin.y])
  let offset = 0, row = 0
  const shown: { line: number, text: string, at: number }[] = []
  for (const [i, g] of split(c.text).entries()) {
    offset += g.length
    while (row + 1 < c.lines.length && offset > c.lines[row + 1].start) row++
    const line = c.lines[row]
    const text = c.text.slice(line.start, Math.min(offset, line.start + line.text.length))
    const last = shown[shown.length - 1]
    if (g === '\n' && row + 1 < c.lines.length) {
      stops.push([keys[i], caretX(c.lines[row + 1], 0), c.lines[row + 1].y])
      continue
    }
    stops.push([keys[i], caretX(line, m.width(c.text.slice(line.start, offset).replace(/\n/g, ''))), line.y])
    if (!text.trim() || (last?.line === row && last.text === text)) continue
    if (last?.line === row && last.at === keys[i]) last.text = text
    else shown.push({ line: row, text, at: keys[i] })
  }
  shown.forEach((s, i) => {
    const line = c.lines[s.line], next = shown[i + 1]
    children.push({
      ...m.label(`${id}-${i}`, s.text, line.ltr ? line.x : line.x + line.width - m.width(s.text), line.y),
      start: s.at, ...(next?.line === s.line && { duration: next.at - s.at }),
    })
  })
  if (o.placeholder && shown[0].at > 0) {
    const ltr = rightward(o.placeholder)
    children.push({
      ...m.label(id + '-placeholder', o.placeholder, ltr ? origin.x : origin.x + origin.width - m.width(o.placeholder), origin.y,
        o.placeholderColor ?? 'rgba(128,128,128,.8)'), duration: shown[0].at,
    })
  }
  if (caret !== false) {
    const path = (pick: 1 | 2): Scalar => {
      const frame = new Map(stops.map(s => [s[0], round(s[pick])]))
      return { keyframes: [...frame], ease: 'step' }
    }
    const done = keys[keys.length - 1], half = Math.max(1, Math.round(fps / 2))
    children.push({
      id: id + '-caret', type: 'rect', fill: caret, width: round(thick), height: round(m.size * 1.05), radius: round(Math.min(2, thick / 2)),
      x: path(1), y: shift(path(2), (m.lineHeight - m.size * 1.05) / 2),
      opacity: bake(done + blinkFrames, f => f < done || Math.floor((f - done) / half) % 2 === 0 ? 1 : 0, true),
    })
  }
  return group(o, c.width, c.height, children)
}

export interface DecodeTextOptions extends TypeStyle, TypePlacement {
  text: string
  width?: number
  align?: TypeAlign
  at?: number
  /** Frames between letters. Default 1.5. */
  gap?: number
  /** Frames a letter searches before it locks. Default 8. */
  flicker?: number
  glyphs?: string
  /** Color while searching. */
  searchColor?: string
  seed?: number
}

/** Letters search through similar-width glyphs, then lock from first to last. */
export function decodeText(o: DecodeTextOptions): Group {
  const { id, at = 0, gap = 1.5, flicker = 8, glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/', seed = 1 } = o
  const m = ruler(o)
  const c = compose(o.text, m, o.width, o.align)
  clock(at, 'at')
  clock(gap, 'gap')
  frames(flicker, 'flicker')
  const pool = split(glyphs)
  need(pool.length > 0, 'glyphs must not be empty')
  const nearest = new Map<string, { text: string, width: number }[]>()
  function candidates(g: string) {
    let list = nearest.get(g)
    if (!list) {
      const lower = g !== g.toUpperCase(), target = m.width(g)
      list = pool.map(p => lower ? p.toLowerCase() : p).filter(p => p !== g)
        .map(text => ({ text, width: m.width(text) }))
        .sort((a, b) => Math.abs(a.width - target) - Math.abs(b.width - target)).slice(0, 8)
      nearest.set(g, list)
    }
    return list
  }
  const children: Layer[] = []
  let i = 0
  for (const line of c.lines) for (const token of line.tokens) {
    for (const g of letters(token.text, m)) {
      const start = Math.ceil(at + i * gap), lock = start + flicker
      const x = line.x + token.x + g.x, width = m.width(g.text)
      const options = /[\p{L}\p{N}]/u.test(g.text) && !WHOLE.test(g.text) ? candidates(g.text) : []
      if (options.length) for (let f = start; f < lock; f += 2) {
        const pick = options[Math.floor(noise(i * 31 + f * 3.5 + seed) * options.length)]
        children.push({
          ...m.label(`${id}-${i}-${f - start}`, pick.text, x + (width - pick.width) / 2, line.y, o.searchColor),
          start: f, duration: Math.min(2, lock - f), ...(!o.searchColor && { opacity: 0.75 }),
        })
      }
      children.push({ ...m.label(`${id}-${i}`, g.text, x, line.y), start: options.length ? lock : start })
      i++
    }
  }
  return group(o, c.width, c.height, children)
}

export interface TrackingTextOptions extends Omit<TypeStyle, 'tracking'>, TypePlacement {
  text: string
  /** Opening and closing letter spacing in em. */
  from: number
  to?: number
  at?: number
  /** Default 30. */
  frames?: number
  width?: number
  /** Default 'center'. The point that stays still. */
  align?: TypeAlign
  /** Fade in over the first third. Default true. */
  fade?: boolean
  ease?: Easing
}

/** One line whose letter spacing opens or closes. Joined scripts move by whole word. */
export function trackingText(o: TrackingTextOptions): Group {
  const { id, from, to = 0, at = 0, frames: span = 30, align = 'center', fade = true, ease = curve.soft } = o
  frames(at, 'at')
  frames(span, 'frames', 1)
  need(Number.isFinite(from) && Number.isFinite(to), 'from and to must be finite')
  const m = ruler(o)
  const c = compose(o.text, m)
  need(c.lines.length === 1, 'trackingText takes a single line')
  const line = c.lines[0]
  // Visual order, so right-to-left lines spread outward too.
  const parts = line.tokens.flatMap(t => letters(t.text, m).map(g => ({ text: g.text, x: t.x + g.x, gaps: 0 })))
    .sort((a, b) => a.x - b.x)
  let gaps = 0
  parts.forEach((p, i) => {
    // The space between words is tracked as well.
    if (i) gaps += p.x - parts[i - 1].x - m.width(parts[i - 1].text) > m.width(' ') / 2 ? 2 : 1
    p.gaps = gaps
  })
  const full = (em: number) => line.width + gaps * em * m.size
  need(Math.min(full(from), full(to)) > 0, 'tracking collapses the line')
  const widest = Math.max(full(from), full(to))
  const box = o.width ?? widest
  need(widest <= box + 0.01, `The line needs ${Math.ceil(widest)} px but width is ${box}`)
  const anchor = align === 'left' ? 0 : align === 'right' ? 1 : 0.5
  const em = (f: number) => from + (to - from) * ease(clamp(f / span))
  const opacity = fade ? bake(span, f => clamp(3 * f / span)) : 1
  return group(o, box, m.lineHeight, parts.map((p, i) => ({
    ...m.label(`${id}-${i}`, p.text, 0, 0), start: at, ...(fade && { opacity }),
    x: bake(span, f => (box - full(em(f))) * anchor + p.x + p.gaps * em(f) * m.size),
  })))
}

export interface HandoffTextOptions extends Omit<TypeStyle, 'fontSize' | 'lineHeight' | 'tracking'>, Omit<TypePlacement, 'x' | 'y' | 'duration'> {
  text: string
  /** Centers and font sizes in the parent's pixels. */
  from: { x: number, y: number, size: number }
  to: { x: number, y: number, size: number }
  /** Frames to read it large. Default 24. */
  hold?: number
  /** Frames to travel. Default 10. */
  travel?: number
  /** Stay after landing. By default it ends as the interface's own copy starts. */
  keep?: boolean
}

/** A result shown large, then carried to its place in the interface. It lands at hold + travel. */
export function handoffText(o: HandoffTextOptions): Label {
  const { from, to, hold = 24, travel = 10, start = 0, keep = false } = o
  frames(hold, 'hold', 1)
  frames(travel, 'travel', 1)
  frames(start, 'start')
  need(!!o.id, 'id must not be empty')
  need(from.size > 0 && to.size > 0, 'sizes must be positive')
  // Draw once at the largest size. Scaling is smooth where a changing font size is not.
  const size = Math.max(from.size * 1.035, to.size)
  const m = ruler({ ...o, fontSize: size })
  const c = compose(o.text, m)
  need(c.lines.length === 1, 'handoffText takes a single line')
  const end = hold + travel
  const p = (f: number) => curve.inOut(clamp((f - hold) / travel))
  return {
    ...m.label(o.id, o.text, 0, 0), start, ...(!keep && { duration: end }),
    x: bake(end, f => from.x + (to.x - from.x) * p(f) - c.width / 2),
    y: bake(end, f => from.y + (to.y - from.y) * p(f) - c.height / 2),
    // Equal ratios read as one move. It creeps while it holds.
    scale: bake(end, f => from.size * (to.size / from.size) ** p(f) * (1 + 0.035 * clamp(f / hold) * (1 - p(f))) / size),
  }
}
