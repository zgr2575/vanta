# Kinetic type

Builders that turn copy into ordinary Vanta layers. Text is measured with Skia
while the scene loads and every move is baked to keyframes, so the result is
plain JSON: seekable, cacheable and the same on every worker.

| You want to | Use |
| --- | --- |
| Bring in a line, mark part of it, take it away | `kineticText` |
| Add or replace words while the line makes room | `buildLine` |
| Count to a value, then to the next one | `rollingNumber` |
| Type into a field | `typedText`, `typingFrames` |
| Resolve letters from random glyphs | `decodeText` |
| Open or close letter spacing | `trackingText` |
| Show a result large, then place it in the interface | `handoffText` |
| Find a word, a letter or a full stop | `measureType` |
| Choose how long to hold | `kineticTextLanded`, `readingFrames` |

## A line with emphasis

```ts
import { defineProject } from '@zgr2575/vanta'
import { kineticText, kineticTextLanded, readingFrames } from '@zgr2575/vanta/kit'

const line = {
  id: 'claim', x: 120, y: 260, width: 1040,
  text: 'Close the books in three days.',
  fontSize: 104, fontWeight: 700, color: '#f4f1ea',
  accent: ['three days'], accentColor: '#7ce0b8',
}
const landed = kineticTextLanded(line)
const leaveAt = landed + 20 + readingFrames(line.text, 30)

export default defineProject({
  width: 1280, height: 720, fps: 30, duration: leaveAt + 20, background: '#14161a',
  layers: [kineticText({
    ...line, leaveAt, leave: 'rise',
    markers: [{ text: 'books', at: landed + 4, textColor: '#14161a' }],
  })],
})
```

- `by` is `letter`, `word` or `line`. `arrive` is `rise` (out of a mask),
  `scale`, `drop`, `slide`, `fade` or `cut`. `leave` is `cut`, `rise`, `fall`,
  `scale` or `fade`.
- The stagger compresses along the line. Pass `times`, one frame per unit, to
  put words on beats instead.
- `accent` and `markers` take whole words or phrases. Case and punctuation do
  not matter. A phrase that is not in the text is an error, not a silent miss.
- `born` is the color units arrive in before they settle.
- Markers are `highlight`, `underline` or `strike`. They follow line breaks and
  reading direction. `textColor` recolors exactly the part that is covered.
- An exit or a marker that starts before its words land is an error.

## Change words in place

```ts
import { buildLine } from '@zgr2575/vanta/kit'

const audience = buildLine({
  id: 'audience', x: 140, y: 300, width: 1000, fontSize: 88, fontWeight: 700,
  words: ['Built', 'for', 'design'], times: [0, 8, 16], arrive: 'rise',
  swaps: [
    { at: 50, index: 2, word: 'engineering' },
    { at: 84, index: 2, word: 'everyone' },
  ],
  wordColors: { 2: '#7ce0b8' },
})
```

The old word rolls out, the new one rolls in and its neighbors move to the new
measured width. A change that arrives during another continues from the current
position. For a single rolling slot, pass one word. For a mark inside the line,
use `{ slot: 90, layers: [...] }` as a word and give those layers unique ids.

## Numbers

```ts
import { rollingNumber } from '@zgr2575/vanta/kit'

const revenue = rollingNumber({
  id: 'revenue', x: 120, y: 260, fontSize: 140, fontWeight: 700, prefix: '$',
  to: [{ at: 0, value: 48210 }, { at: 90, value: 61900 }], frames: 45,
})
const uptime = rollingNumber({
  id: 'uptime', x: 120, y: 460, fontSize: 80, suffix: '%', decimals: 1,
  mode: 'roll', to: [{ at: 10, value: 99.9 }],
})
```

`step` shows whole digits on every frame. `roll` turns masked reels. Columns have
a fixed width, so nothing jitters, and each count ends on the exact value. Set
`separator` and `point` for other locales.

## Type, decode, track, hand off

```ts
import { decodeText, handoffText, trackingText, typedText, typingFrames } from '@zgr2575/vanta/kit'

const prompt = { text: 'Summarize March, please', at: 12, fps: 30 }
const field = typedText({ id: 'prompt', x: 80, y: 80, fontSize: 36, placeholder: 'Ask anything', ...prompt })
const keySounds = typingFrames(prompt.text, prompt) // one frame per character

const code = decodeText({ id: 'code', x: 80, y: 180, fontSize: 64, text: 'Access granted' })
const title = trackingText({ id: 'title', y: 320, width: 1280, fontSize: 72, text: 'WAVE ONE', from: 0.6, to: 0.08 })
const total = handoffText({
  id: 'total', text: '$4,280', fontWeight: 700,
  from: { x: 640, y: 360, size: 220 }, to: { x: 1010, y: 190, size: 40 },
}) // the interface's own copy starts at frame 24 + 10
```

## Land an object on a letter

```ts
import { measureType } from '@zgr2575/vanta/kit'

const type = { fontSize: 120, fontWeight: 700 }
const { ink } = measureType('Ship it.', type).letters.at(-1)!
const dot = { id: 'dot', type: 'ellipse' as const, fill: '#7ce0b8',
  x: 120 + ink.x, y: 260 + ink.y, width: ink.width, height: ink.height }
```

## Fonts

Builders run before the project loads its fonts. For a font from
`project.fonts`, pass the same file as `fontFile` so it can be measured. A URL
works from any directory. System fonts only need `fontFamily`.

```ts
const brand = {
  fontFamily: 'Brand',
  fontFile: new URL('./fonts/brand.ttf', import.meta.url),
}
```

## Details

- Times inside a builder are relative to its `start`. Use `duration` to end the
  whole group. Every layer id starts with the `id` you give.
- `lineHeight` is in pixels and `tracking` is in em.
- Letters are graphemes, so emoji and combining marks stay whole. Arabic, Hebrew
  and Indic scripts move by word, because splitting them breaks joins or order.
  Chinese, Japanese and Thai are divided into words by the runtime's dictionary.
- Mixed left-to-right and right-to-left lines are ordered by run. Nested runs and
  punctuation at a run boundary can differ from a full bidi layout.
- `inspect` can report `text-overflow`, `offscreen` or `low-contrast` on frames
  where text is still inside a mask or fading. Check the resting frame.
- There is no blur or 3D flip: Vanta layers do not have either.
- `rollingNumber` in `step` mode writes a label for each digit change. A long
  count of a large number is the heaviest output here, about 30 KB of JSON for
  five digits over 60 frames.
