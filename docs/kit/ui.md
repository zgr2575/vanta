# Interface motion

Build product films from real captures and ordinary Vanta layers. Every helper
returns a `Group` or `Scalar` that survives JSON and seeks to any frame. No
browser is needed at render time.

| You want to | Use |
| --- | --- |
| Point at something and click it | `pointer`, `pressScale`, `contact` |
| Magnify part of a real capture | `screenshotFocus` |
| Present a capture as an app | `windowFrame`, `windowContent` |
| Read down a long page | `scrollViewport` |
| Move one highlight between items | `selection` |
| Assemble a panel | `layeredBuild` |

Colors, labels, regions and captures are inputs. Choose them for the viewer: an
approval amount for finance, a failing check for engineers, a queue for support.

## Guide a viewer through a capture

Capture at 2x or higher so magnified text stays sharp. `stage`, `regions` and
pointer positions all use interface pixels, not pixels in the image file.

```ts
import { defineProject } from '@zgr2575/vanta'
import { contact, screenshotFocus, windowContent, windowFrame } from '@zgr2575/vanta/kit'

const fps = 30
const frame = { x: 180, y: 68, width: 1440, height: 943 }
const row = { x: 211, y: 432, width: 564, height: 70 }

export default defineProject({
  width: 1800, height: 1080, fps, duration: 180, background: '#e4e7ef',
  layers: [windowFrame({
    ...frame, id: 'app', fps, title: 'Purchase requests', enter: 0,
    children: [screenshotFocus({
      id: 'tour', fps, src: './capture@2x.png', stage: { width: 1440, height: 900 },
      viewport: { ...windowContent(frame), x: 0, y: 0 },
      regions: { requests: { x: 200, y: 249, width: 585, height: 351 } },
      moves: [{ at: 30, frames: 30, to: 'requests' }, { at: 130, frames: 30, to: 'stage' }],
      pointer: {
        from: { x: 900, y: 720 }, appear: 20,
        moves: [{ at: 36, frames: 28, to: { x: 480, y: 468 } }],
        clicks: [72], retreat: { at: 105 },
      },
      overlays: [contact({ id: 'answer', fps, at: 72, region: row })],
    })],
  })],
})
```

The view, dimming and outline use one timing curve. The pointer follows its
target through the zoom but keeps its own size. Set `dim: 0` or `accent: false`
to remove either part. A region that cannot fit without showing space beyond
the capture is an error, as in [focusCamera](../motion-design.md).

## Make a click believable

```ts
const clicks = [48]
const layers = [
  { id: 'approve', type: 'group', x: 700, y: 420, width: 220, height: 56,
    scale: pressScale(clicks, 30), children: button },
  contact({ id: 'approve-edge', fps: 30, at: 48, region: { x: 700, y: 420, width: 220, height: 56 }, radius: 14, depth: 0.05 }),
  pointer({ id: 'hand', fps: 30, from: { x: 300, y: 620 },
    moves: [{ at: 12, frames: 26, to: { x: 820, y: 452 } }], clicks, retreat: { at: 70 } }),
]
```

`button` is your own `Layer[]`. Give the pressed group a width and height so it
scales about its center.

The tip is the contact point. It arrives without overshoot and must be still for
0.1 seconds before a click. Otherwise `pointer` throws. The press is deepest on
the click frame. Change the product state on that frame too, and leave at least
half a second to read it before `retreat`. `pressScale` shrinks by 5% by default. Give
`contact` the same `depth`, or omit it when the target does not shrink.

Moves arc by 14% of their distance, up to 120 px. Set `bow: 0` for a drag along
a track, or a negative value to bend the other way.

## Move one selection

```ts
selection({ id: 'choice', fps: 30, stops: [
  { at: 20, region: { x: 80, y: 120, width: 420, height: 64 } },
  { at: 65, region: { x: 80, y: 248, width: 420, height: 64 } },
] })
```

Stops may interrupt each other. Movement keeps its speed instead of jumping.
Add `handles: true` for design tools: the first frame drags open from its
top-left corner.

## Scroll and build

```ts
scrollViewport({ id: 'feed', fps: 30, x: 0, y: 0, width: 640, height: 480, contentHeight: 1600,
  children: rows, moves: [{ at: 20, frames: 36, to: 520 }] })

layeredBuild([card, heading, total, action], { id: 'summary', fps: 30, at: 40 })
```

Order `layeredBuild` from back to front. Keep it to parts that mean something
alone, roughly three to six. Scroll once and stop on the evidence.

## Limits

- `windowFrame` insets content slightly at the sides and bottom so square
  corners stay inside its rounded outline.
- Keep `rotation` off parents of a pointer or its tip will not match the target.
- Shadow blur does not scale with a parent. Put windows outside the camera.
- Helpers do not add sound or change product state. Use the click frame for both.
