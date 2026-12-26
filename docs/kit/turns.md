# Turns

A turn joins two scenes with one move. Each function returns a single `Group` made of ordinary Vanta layers, so it works in TypeScript, JSX and exported JSON, and needs no browser or runtime.

```ts
import { defineProject } from '@zgr2575/vanta'
import { diveTurn } from '@zgr2575/vanta/kit'
import { overview, detail } from './scenes.js' // each exports Layer[]

const size = { width: 1920, height: 1080 }

export default defineProject({
  ...size, fps: 30, duration: 180,
  layers: [diveTurn('open-card', {
    size, from: overview, to: detail,
    at: 60, frames: 24,
    box: { x: 690, y: 360, width: 530, height: 440, radius: 36 },
  })],
})
```

## Timing

| Option | Meaning |
| --- | --- |
| `at` | First frame of the move, relative to the turn's group. |
| `frames` | Length of the move, at least 2. |
| `duration` | Length of the whole group. Defaults to the parent's. |
| `ease` | A Vanta ease name or a function from 0–1 to 0–1. |

The old scene's clock starts with the group. The next scene's clock starts at `at`, or at the cut for `velocityTurn`. From frame `at + frames`, only `to` is left, without any transform. `matchTurn` and `collapseTurn` also keep their shared shape. Hold important text entrances until the turn lands.

To chain turns, start the second group at a frame after the first has landed. Give it the middle scene as `from`, with its clock offset to match. A layer id may appear only once in a project, so rename the ids in that second copy.

Both scenes must paint their own full-frame background, except in `velocityTurn`. Boxes and points are frame pixels measured from the top left.

## Choosing one

| Function | Use it when | Main options |
| --- | --- | --- |
| `portalTurn` | The next scene opens from a point or object. | `focus`, `shape` (`circle`, `ellipse`, `lens`, `hexagon`, `diamond`), `radius`, `inner`, `rim` |
| `windowTurn` | A button or card was pressed and becomes the next screen. | `box`, `face`, `carry` |
| `diveTurn` | The camera enters a card, screen or tile. | `box`, `shape`, `depth`, `reveal` |
| `matchTurn` | The same shape has a role in both scenes. | `a`, `b` |
| `collapseTurn` | A row becomes a small status pill. | `a`, `b` |
| `splitTurn` | The old picture is cut and opens or slides apart. | `angle`, `focus`, `travel`, `stagger`, `settle` |
| `shoveTurn` | Lines or rows leave one after another. | `bands`, `cuts`, `angle`, `stagger`, `alternate` |
| `maskTurn` | A graphic edge sweeps through, with parallax. | `angle`, `parallax`, `push`, `colors`, `blade` |
| `blockTurn` | A digital, ragged front carries the next scene in. | `colors`, `origin`, `tile`, `cell`, `ragged`, `seed` |
| `whipTurn` | Two places sit side by side. | `direction` |
| `velocityTurn` | A fast cut between content on one shared ground. | `ground`, `direction`, `build`, `travel`, `enter` |
| `frameTurn` | The old frame shrinks to a panel and closes. | `box`, `follow`, `rim` |

## Shared shapes

Leave the shared shape out of both scenes. The turn draws it before, during and after the move, so it never doubles or jumps.

```ts
matchTurn('icon-to-button', {
  size, from: iconsWithoutTheTile, to: screenWithoutTheButton, at: 40,
  a: { x: 738, y: 412, width: 120, height: 120, radius: 28, fill: '#f08a4b' },
  b: { x: 120, y: 880, width: 360, height: 108, radius: 54, fill: '#2f7d6b', content: buttonLabel },
})
```

`content` is laid out in its own box's pixels. The first content fades early and the second fades in late. In `windowTurn`, `face` does the same job for the pressed control.

## Blocks from a point

```ts
blockTurn('burst', {
  size, from: home, to: ledger, at: 30, frames: 28,
  origin: { x: 300, y: 934 }, // or a direction in degrees
  tile: 'diamond', cell: 120, colors: ['#f08a4b', '#1d3530'],
})
```

The blocks hide the moving edge of a single mask, so the frame never fills with flat color. Use colors the film already has. The same `seed` always gives the same pattern.

## Cost and limits

- Each scene appears once in the output, except in `splitTurn` (two copies of `from`) and `shoveTurn` (one per band, at most eight). Copies after the first get the suffix `-<turn id>-<index>`. Avoid putting video in those two turns, since each copy is decoded.
- Curved windows are built from nested rotated clips: circles have 48 sides. `rim` helps to define the edge.
- There is no blur or motion smear. Keep whips and velocity cuts short.
- Diagonal `maskTurn` moves enlarge the scenes slightly while they are displaced, so no edge is bared. Diagonal planes move as real panels and show the corners of the old frame. For `travel: 'along'`, angles of 0 or 90 are cleanest.
- Wide pans in `diveTurn` wait until the picture is large enough to cover the frame.
