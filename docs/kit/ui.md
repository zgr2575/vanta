# Interface motion

Build product films from real captures and ordinary Vanta layers. The
authoring helpers produce serializable layers and tracks that seek to any
frame. No browser is needed at render time.

| You want to | Use |
| --- | --- |
| Point at something and click it | `pointer`, `pressScale`, `contact` |
| Magnify part of a real capture | `screenshotFocus` |
| Present a capture as an app | `windowFrame`, `windowContent` |
| Read down a long page | `scrollViewport` |
| Move one highlight between items | `selection` |
| Assemble a panel | `layeredBuild` |
| Expand a row and move its neighbors | `uiLayout` |

Colors, labels, regions and captures are inputs. Choose them for the viewer: an
approval amount for finance, a failing check for engineers, a queue for support.

## Animate the controls themselves

When viewers need to read a label at close range, draw it as text. Keep the
recording for the wide view or to show real output. Check the two states
against the capture and identify any illustrative reconstruction.

The [working example](../../examples/reflow.ts) expands an item in a list
and moves the second row in response. This smaller version shows the shared
timing and geometry.

```ts
import { defineProject } from '@zgr2575/vanta'
import { pointer, uiLayout } from '@zgr2575/vanta/kit'

const click = 30
const ui = uiLayout({
  row: { x: 100, y: 100, width: 440, height: 64 },
  next: { x: 100, y: 176, width: 440, height: 64 },
}, [
  { at: click, frames: 16, to: { row: { height: 134 }, next: { y: 246 } } },
])
const r = ui.at('row', click)
export default defineProject({
  width: 640, height: 360, duration: 90, fps: 30, background: '#edf1f8',
  layers: [
    { type: 'group', id: 'first', ...ui.boxes.row, clipRadius: 12, children: [
      { type: 'rect', id: 'paper', fill: '#ffffff' },
      { type: 'text', id: 'title', text: 'Delivery window', x: 20, y: 18, fontSize: 22, color: '#182439' },
      { type: 'text', id: 'time', text: '11:15', x: 20, y: 72, fontSize: 32, color: '#215ed1', start: click + 11 },
    ] },
    { type: 'rect', id: 'second', ...ui.boxes.next, radius: 12, fill: '#ffffff' },
    { type: 'text', id: 'address', text: 'Drop-off address', fontSize: 22, color: '#182439',
      ...ui.pin('next', { u: 0, dx: 20, dy: -14 }) },
    pointer({ id: 'tip', fps: 30, from: { x: 570, y: 280 }, clicks: [click],
      moves: [{ at: 0, frames: 24, to: { x: r.x + 160, y: r.y + r.height / 2 } }],
      retreat: { at: click + 1 } }),
  ],
})
```

Each name starts with an explicit rectangle in the same parent space.
Moves update only the listed fields. A control can begin its next move
when the previous one ends. Different controls can move simultaneously.
An optional `ease` accepts a function, with `easings.travel` as the default.
Keep dimensions nonnegative even during overshoot.

- Spread `ui.boxes.name` on a shape or group. A group's children keep their
  local sizes. Reposition or clip them as appropriate.
- `ui.pin(name, {u, v, dx, dy})` returns animated x and y tracks. The
  default anchor is the center. Use `u: 1, v: 0` for the top-right corner,
  then offset in pixels. A pin positions the **origin** of the attached
  layer. Subtract half the icon dimensions to center it.
- `ui.at(name, frame)` samples the local rectangle. Aim a resting pointer
  at that point or give it the same camera transform as the target.

Use the same start frame for boxes and pins. For a late label, place it
inside a group that starts on the layout clock and delay the child. The
layout helper does not infer DOM flow or text wrapping. Specify how much
room the expanded content needs. Export the layers, not the layout helper.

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
