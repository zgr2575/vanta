# 3D objects

Seven procedural props built from [mesh layers](../mesh.md). Each function returns one plain, serializable `Group`. The group sorts its own parts by depth, so solids pass in front of and behind each other correctly.

```ts
import { defineProject } from '@zgr2575/vanta'
import { dial } from '@zgr2575/vanta/kit'

export default defineProject({
  width: 1280, height: 720, fps: 30, duration: 120, background: '#111417',
  layers: [dial({
    id: 'load', width: 1280, height: 720, frames: 60, value: 0.72,
    colors: { base: '#2a2f36', knob: '#d4d8de', tick: '#5a626d', active: '#b8ff4a', pointer: '#ff5a36' },
  })],
})
```

## Choose by what the shot has to say

| Function | Use it for | Key options |
| --- | --- | --- |
| `deviceTurn` | An interface reveal. A thin device turns to face the viewer while its interface settles onto the glass | `device`, `blocks`, `content`, `from`, `turn` |
| `tileTransition` | A change of scene. Solid tiles close over one scene and open on the next | `outgoing`, `incoming`, `colors`, `columns`, `from`, `axis` |
| `cubeMark` | A logo or symbol made of square cells. A cube bursts and lands as the mark | `pattern`, `colors`, `cell`, `gap`, `hold` |
| `gemOrbit` | A single prized idea. A cut gem turns among orbiting shards | `size`, `shards`, `turns`, `motion`, `seed` |
| `documentDeck` | Reports, invoices, research. A pile lifts off the table and fans out | `page`, `pages`, `present`, `spacing` |
| `packageUnfold` | A launch or delivery. A carton opens, the product rises and the walls fold flat | `carton`, `label`, `product`, `unfold` |
| `dial` | One value, level or setting. The knob lights the scale as it turns | `value`, `from`, `ticks`, `sweep`, `tilt` |

One of these per film is usually enough. They are props, not a style.

## Shared options

- `id`, `width`, `height`: required. The object is centered in this box. Set `x`, `y` and `start` as on any layer.
- `frames`: frames to bake. The last pose holds afterwards.
- `lens`: camera distance as a multiple of the longer side. The default is 8. Try 4 for more drama. `packageUnfold` defaults to 400, which is close to parallel, because strong perspective opens gaps at its hinges.
- `shadow`: a group shadow around the silhouette.

## Fit the brand

Colors have no defaults, so every film has to choose its own. Go past color too:

- Draw the real symbol in `pattern`: `['##.#', '...#', '#...', '#.##']`. Give each character its own color with `colors: { '#': '#2f55d4', o: '#ffb000' }`.
- Copy the layout of the actual product into `blocks`, and of the actual document or parcel into `marks` and `label`. Marks are rectangles in surface pixels: `{ x, y, width, height, fill, radius }`.
- Match `radius`, `bezel` and proportions to the real device. A wide `device` makes a laptop display or a wall panel.
- Set the temperament with timing: a long `turn` and `settle` for calm, a short one for energy.

Faces are lit from the upper left. A face that looks straight at the viewer shows about 80% of its color, so `#ffffff` becomes light gray. Pick a slightly brighter color, or cover the landed object with flat layers when a color must be exact.

## Recipes

Land on a real interface. `content` uses screen pixels and fades in at exact size once the device is square to the viewer:

```ts
deviceTurn({
  id: 'app', width: 1280, height: 720, frames: 60,
  device: { width: 290, height: 590, radius: 44, bezel: 10 },
  colors: { body: '#34363c', screen: '#fffaf0' },
  blocks: [{ x: 20, y: 74, width: 230, height: 150, radius: 18, fill: '#ff7a4d' }],
  content: [{ id: 'capture', type: 'image', src: 'home.png', width: 270, height: 570 }],
})
```

Join two scenes. Both are ordinary layer arrays, and the swap happens at the middle frame, while the tiles are closed:

```ts
tileTransition({
  id: 'join', width: 1280, height: 720, start: 90, frames: 50, from: 'top-left',
  colors: ['#ff5a36', '#ff7a4d'], outgoing: [problem], incoming: [answer],
})
```

Layers in `outgoing` and `incoming` count frames from the start of their own scene, so `incoming` begins at 0 when it appears.

Bring one page forward from the deck once the spread has finished:

```ts
documentDeck({
  id: 'reports', width: 1280, height: 720, frames: 120, spread: 42, present: 80,
  page: { width: 300, height: 400, radius: 6 }, edge: '#c9c4b8',
  pages: [
    { fill: '#fffdf7', marks: [{ x: 26, y: 28, width: 120, height: 16, fill: '#22252b' }] },
    { fill: '#fffdf7' }, { fill: '#fffdf7' },
  ],
})
```

`gemOrbit` loops when the project lasts exactly `frames`. Use `motion: 'gather'` to open on it, or `'burst'` to leave.

## Limits

- Text and pictures can't be drawn on a turning surface. Use marks while it moves and `content` once it lands.
- There are no reflections or cast shadows between parts.
- Motion is baked for every frame. A four-second object is roughly 0.1 to 1.5 MB as JSON, and the dial and dense tile grids are the largest. Lower `ticks`, `columns` or `frames` to shrink it.
- Gradients on the carton, pages or mark follow the part's outline and can be lit less accurately while it turns. Plain colors are safest there.
