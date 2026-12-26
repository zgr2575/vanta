import assert from 'node:assert/strict'
import test from 'node:test'
import type { Canvas } from '@napi-rs/canvas'
import { prepare } from '../src/draw.js'
import { buildLine, decodeText, handoffText, kineticText, kineticTextLanded, measureType, readingFrames, rollingNumber,
  trackingText, typedText, typingFrames } from '../src/kit/type.js'
import { validateProject } from '../src/load.js'
import { sample } from '../src/time.js'
import type { Label, Layer, Project } from '../src/types.js'

const style = { fontSize: 40, fontWeight: 600 }
const near = (a: number, b: number, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`)

async function stage(...layers: Layer[]) {
  const project: Project = { width: 640, height: 200, fps: 30, duration: 240, layers }
  validateProject(project)
  assert.deepEqual(JSON.parse(JSON.stringify(project)), project)
  const { draw } = await prepare(project, '.')
  return (frame: number) => {
    const { canvas, bounds, issues } = draw(frame, undefined, true)
    return { canvas, bounds, issues, pixels: Buffer.from(canvas.data()), ink: ink(canvas) }
  }
}

/** Box of everything brighter than the black background. */
function ink(canvas: Canvas) {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
  let left = width, right = -1, top = height, bottom = -1, sum = 0
  for (let i = 0; i < data.length; i += 4) {
    const v = data[i] + data[i + 1] + data[i + 2]
    sum += v
    if (v < 120) continue
    const x = i / 4 % width, y = Math.floor(i / 4 / width)
    left = Math.min(left, x); right = Math.max(right, x)
    top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  return { left, right, top, bottom, sum }
}

function mismatch(a: Buffer, b: Buffer) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length
}

const plain = (text: string, more: Partial<Label> = {}): Layer =>
  ({ id: 'plain', type: 'text', text, x: 20, y: 40, fontSize: 40, fontWeight: 600, lineHeight: 48, color: '#fff', ...more })

test('split text lands on the same pixels as an ordinary label, with kerning and accents intact', async () => {
  for (const text of ['AVATAR To Yes', 'Ẩn Ệ café', '👩‍👩‍👧 ok 🇫🇷', 'שלום עולם', 'مرحبا بالعالم', 'नमस्ते दुनिया', '日本語の文字']) {
    const expected = (await stage(plain(text)))(0).pixels
    for (const by of ['letter', 'word', 'line'] as const) for (const arrive of ['rise', 'scale', 'drop', 'slide'] as const) {
      const options = { ...style, id: 'k', x: 20, y: 40, text, by, arrive }
      const draw = await stage(kineticText(options))
      const landed = draw(kineticTextLanded(options))
      assert.ok(mismatch(landed.pixels, expected) < 0.25, `${text} ${by} ${arrive}: ${mismatch(landed.pixels, expected)}`)
      assert.deepEqual(landed.issues, [])
    }
  }
})

test('a rising line stays inside its mask, starts empty and leaves nothing behind', async () => {
  const options = { ...style, id: 'k', x: 20, y: 40, text: 'Extraordinarily jÅgged', leave: 'rise' as const }
  const landed = kineticTextLanded(options)
  const draw = await stage(kineticText({ ...options, leaveAt: landed + 20 }))
  assert.equal(draw(0).ink.sum, 0)
  const rest = draw(landed)
  for (let f = 1; f < landed; f++) {
    const { ink } = draw(f)
    if (ink.right < 0) continue
    assert.ok(ink.top >= rest.ink.top - 4 && ink.bottom <= 40 + 48 + 14, `frame ${f} escapes the mask`)
  }
  assert.deepEqual(draw(landed + 19).pixels, rest.pixels)
  assert.equal(draw(landed + 60).ink.sum, 0)
  assert.throws(() => kineticText({ ...options, leaveAt: landed }), /lands at/)
})

test('staggers keep subframe timing and exact times are honored', () => {
  const letters = kineticText({ ...style, id: 'k', text: 'motion', by: 'letter', arrive: 'fade' }).children as Label[]
  assert.deepEqual(letters.map(l => l.start), [0, 2, 3, 4, 5, 6])
  assert.ok(sample(letters[1].opacity, 0) > 0, 'a letter due at 1.6 has already begun on frame 2')
  const beats = kineticText({ ...style, id: 'k', text: 'on the beat', arrive: 'cut', times: [3, 11, 30] }).children
  assert.deepEqual(beats.map(l => l.start), [3, 11, 30])
  assert.throws(() => kineticText({ ...style, id: 'k', text: 'on the beat', times: [3] }), /3 units/)
})

test('accents color phrases but not punctuation, and birth colors settle', async () => {
  const draw = await stage(kineticText({ ...style, id: 'k', x: 20, y: 40, text: 'Ship in real time.', arrive: 'cut', gap: 0,
    accent: ['Real Time'], accentColor: '#f00', born: '#00f' }))
  const colors = draw(20).bounds.filter(b => b.type === 'text').map(b => b.text)
  assert.deepEqual(colors, ['Ship', 'in', 'real', 'time', '.'])
  const at = (f: number, text: string) => {
    const { canvas, bounds } = draw(f)
    const b = bounds.find(b => b.text === text)!
    const { data } = canvas.getContext('2d').getImageData(Math.round(b.x), 40, Math.ceil(b.width), 48)
    return [0, 1, 2].map(c => data.reduce((m, v, i) => i % 4 === c ? Math.max(m, v) : m, 0))
  }
  assert.ok(at(0, 'real')[2] > 200)
  assert.deepEqual(at(20, 'real'), [255, 0, 0])
  assert.deepEqual(at(20, 'Ship'), [255, 255, 255])
  assert.throws(() => kineticText({ ...style, id: 'k', text: 'Ship', accent: ['shp'] }), /whole words/)
})

test('text wraps by words, inside long tokens and in scripts without spaces', () => {
  for (const text of ['A reasonably long sentence to wrap', 'https://example.com/averylongpath/without/spaces', '私は毎日新しいことを学びます。', '👩‍👩‍👧'.repeat(12)]) {
    const m = measureType(text, style, 200)
    assert.ok(m.lines.length > 1)
    for (const line of m.lines) assert.ok(line.width <= 200.01)
    assert.equal(m.words.map(w => w.text).join(''), text.replace(/\s/g, ''))
  }
  const [first, second] = measureType('שלום עולם', style).words
  assert.ok(first.x > second.x, 'right-to-left words run leftward')
})

test('markers sweep behind landed words across lines and recolor only what they cover', async () => {
  // Break after "books" whatever font the system picks.
  const width = measureType('Close the books', style).width + 1
  const options = { ...style, id: 'k', x: 20, y: 20, width, text: 'Close the books in three days', arrive: 'cut' as const, gap: 0 }
  const draw = await stage(kineticText({ ...options, markers: [{ text: 'books in three', at: 10, frames: 20, color: '#ff0', textColor: '#000' }] }))
  assert.equal(draw(30).bounds.filter(b => b.type === 'rect').length, 2)
  let previous = 0
  for (let f = 10; f <= 30; f++) {
    const covered = draw(f).bounds.filter(b => b.type === 'rect').reduce((n, b) => n + b.width, 0)
    assert.ok(covered >= previous)
    previous = covered
  }
  const book = measureType(options.text, style, width).words[2]
  const { canvas, issues } = draw(30)
  assert.deepEqual(issues, [])
  const box = canvas.getContext('2d').getImageData(Math.round(20 + book.x), 20 + book.y + 12, Math.floor(book.width), 24).data
  let dark = 0, yellow = 0, white = 0
  for (let i = 0; i < box.length; i += 4) {
    if (box[i] > 230 && box[i + 2] > 180) white++
    else if (box[i] > 230) yellow++
    else if (box[i] < 30) dark++
  }
  assert.ok(dark > 50 && yellow > 50)
  assert.equal(white, 0)
  assert.throws(() => kineticText({ ...options, at: 20, markers: [{ text: 'books', at: 5 }] }), /before its words land/)
})

test('a building line keeps its spacing, stays continuous and fits every swap', async () => {
  const line = buildLine({ ...style, id: 'b', x: 20, y: 40, width: 600, words: ['Built', 'for', 'design'], times: [0, 6, 12],
    swaps: [{ at: 40, index: 2, word: 'engineering' }, { at: 46, index: 0, word: 'Made' }, { at: 80, index: 2, word: 'you' }] })
  const draw = await stage(line)
  for (const f of [30, 70, 110]) {
    const { ink, issues } = draw(f)
    near((ink.left + ink.right) / 2, 320, 4)
    assert.deepEqual(issues, [])
  }
  const middle = line.children.find(l => l.id === 'b-1-0-mask')!
  for (let f = 1; f < 110; f++) near(sample(middle.x, f), sample(middle.x, f - 1), 45)
  assert.equal(sample(middle.x, 34), sample(middle.x, 20), 'the line rests until the swap')
  assert.deepEqual(draw(70).bounds.filter(b => b.type === 'text').map(b => b.text), ['Made', 'for', 'engineering'])
  const slot = buildLine({ ...style, id: 's', words: ['in', { slot: 44, layers: [{ id: 'dot', type: 'ellipse', width: 40, height: 40, fill: 'red' }] }, 'Slack'] })
  assert.ok((await stage(slot))(0).bounds.some(b => b.id === 'dot'))
  assert.throws(() => buildLine({ ...style, id: 'b', width: 40, words: ['Too wide'] }), /needs/)
  assert.throws(() => buildLine({ ...style, id: 'b', words: ['a'], swaps: [{ at: 5, index: 0, word: 'b' }, { at: 9, index: 0, word: 'c' }] }), /before word 0/)
})

test('numbers count exactly, with fixed columns, signs and decimals', async () => {
  const shown = async (options: Omit<Parameters<typeof rollingNumber>[0], 'id' | 'fontSize'>, frame: number) => {
    const { bounds, issues } = (await stage(rollingNumber({ ...style, id: 'n', x: 20, y: 40, ...options })))(frame)
    assert.deepEqual(issues, [])
    return bounds.filter(b => b.type === 'text').sort((a, b) => a.x - b.x).map(b => b.text).join('')
  }
  for (const mode of ['step', 'roll'] as const) {
    assert.equal(await shown({ to: [{ at: 0, value: 1234567 }], prefix: '$', mode }, 40), '$1,234,567')
    assert.equal(await shown({ to: [{ at: 0, value: 1.005 }], decimals: 2, suffix: '%', mode }, 40), '1.01%')
    assert.equal(await shown({ from: 5, to: [{ at: 0, value: -1200 }], prefix: '€', separator: '.', point: ',', mode }, 40), '−€1.200')
    assert.equal(await shown({ from: 1000, to: [{ at: 5, value: 7 }], mode }, 0), '1,000')
    assert.equal(await shown({ from: 1000, to: [{ at: 5, value: 7 }], mode }, 60), '7')
  }
  assert.equal(await shown({ to: [{ at: 0, value: 80 }, { at: 60, value: 20 }] }, 50), '80')
  const parsed = async (f: number) => Number((await shown({ to: [{ at: 0, value: 98765 }] }, f)).replaceAll(',', ''))
  let last = -1
  for (let f = 0; f <= 40; f += 4) {
    const value = await parsed(f)
    assert.ok(value >= last)
    last = value
  }
  assert.throws(() => rollingNumber({ ...style, id: 'n', to: [{ at: 0, value: Infinity }] }), /finite/)
})

test('typing keeps its layout, whole graphemes and a caret at the insertion point', async () => {
  const text = 'hé 👩‍👩‍👧, find\nthe rest'
  const keys = typingFrames(text)
  assert.equal(keys.length, 19)
  const layer = typedText({ ...style, id: 't', x: 20, y: 40, text, placeholder: 'Ask' })
  const draw = await stage(layer)
  assert.deepEqual(draw(0).bounds.filter(b => b.type === 'text').map(b => b.text), ['Ask'])
  for (const f of keys) for (const b of draw(f).bounds) {
    if (b.text) assert.ok(text.split('\n').some(line => line.startsWith(b.text!)), b.text)
  }
  const done = draw(keys.at(-1)!)
  assert.deepEqual(done.bounds.filter(b => b.type === 'text').map(b => b.text), text.split('\n'))
  const caret = done.bounds.find(b => b.id === 't-caret')!
  near(caret.x, 20 + measureType('the rest', style).width + 1.6, 0.1)
  assert.ok(caret.y > 88)
})

test('decoding locks in order without moving, and never scrambles joined scripts', async () => {
  const draw = await stage(decodeText({ ...style, id: 'd', x: 20, y: 40, text: 'Decode Me' }))
  assert.notEqual(draw(4).bounds.find(b => b.id === 'd-0-4')!.text, 'D')
  assert.ok(mismatch(draw(60).pixels, (await stage(plain('Decode Me')))(0).pixels) < 0.25)
  assert.deepEqual(draw(5).pixels, draw(5).pixels)
  const arabic = decodeText({ ...style, id: 'd', text: 'مرحبا بالعالم' })
  assert.deepEqual(arabic.children.map(l => (l as Label).text), ['مرحبا', 'بالعالم'])
})

test('tracking closes onto the plain line around a still center', async () => {
  const width = measureType('WAVE ONE', style).width
  const draw = await stage(trackingText({ ...style, id: 'w', x: 20, y: 40, text: 'WAVE ONE', from: 0.5, width: 600 }))
  const middle = (f: number) => { const { ink } = draw(f); return (ink.left + ink.right) / 2 }
  near(middle(12), middle(30), 3)
  assert.ok(draw(12).ink.right - draw(12).ink.left > draw(30).ink.right - draw(30).ink.left)
  assert.ok(mismatch(draw(30).pixels, (await stage(plain('WAVE ONE', { x: 20 + (600 - width) / 2 })))(0).pixels) < 0.25)
})

test('a handoff lands on the interface copy', async () => {
  const label = handoffText({ id: 'h', text: '$4,280', fontWeight: 600, from: { x: 320, y: 100, size: 120 }, to: { x: 120, y: 60, size: 40 }, keep: true })
  const { bounds } = (await stage(label))(34)
  near(bounds[0].x + bounds[0].width / 2, 120, 0.1)
  near(bounds[0].y + bounds[0].height / 2, 60, 0.1)
  near(bounds[0].width, measureType('$4,280', style).width, 0.6)
  assert.equal(handoffText({ id: 'h', text: 'x', from: { x: 0, y: 0, size: 9 }, to: { x: 0, y: 0, size: 5 } }).duration, 34)
})

test('invalid styles fail early and reading time grows with the copy', () => {
  assert.throws(() => measureType('x', { fontSize: 0 }), /fontSize/)
  assert.throws(() => measureType('  \n', style), /empty/)
  assert.throws(() => measureType('x', { fontSize: 20, fontFile: 'missing.ttf' }), /missing/)
  assert.ok(readingFrames('One two three four five', 30) > readingFrames('One', 30))
})
