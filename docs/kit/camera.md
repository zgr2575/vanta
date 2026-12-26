# Camera and depth

These helpers bake camera moves into plain keyframes. Everything they put in a layer is ordinary scene JSON.

| Shot | Helper |
| --- | --- |
| Push or travel through several views without stopping at each one | `travelCamera` |
| Fly over the steps of a product workflow | `flyThrough` |
| Track a moving subject, look away, then return | `followSubject` |
| Separate foreground, subject and background | `multiplane` |
| Frame a real capture and find details inside it | `frameScreenshot` |
| Turn a rectangle into a view | `lookAt` |

For moves that start and stop on named regions, use [`focusCamera`](../motion-design.md). The two work together: `multiplane` accepts any camera track, and `toScreen` pins an overlay to one.

## Fly through a workflow

This is a complete film. Each panel uses its own coordinates and is clipped to its box. The route draws ahead of the camera.

```ts flight
import { defineProject, type Layer } from '@zgr2575/vanta'
import { flyThrough } from '@zgr2575/vanta/kit'

const steps = [
  { id: 'capture', title: 'Capture', note: '12 screens collected', color: '#6d7cff' },
  { id: 'review', title: 'Review', note: '3 comments resolved', color: '#e58a4e' },
  { id: 'ship', title: 'Ship', note: 'Live in 4 regions', color: '#35b58a' },
]
const viewport = { width: 1280, height: 720 }

const flight = flyThrough({
  id: 'workflow', viewport, stagger: 150, dwell: 40, travel: 50,
  drift: { x: 5, y: 3, period: 180 },
  panels: steps.map(({ id, title, note, color }) => ({
    id, width: 880, height: 500,
    children: [
      { id: id + '-bg', type: 'rect', fill: '#f5f3ee', radius: 24 },
      { id: id + '-tab', type: 'rect', x: 56, y: 60, width: 72, height: 12, radius: 6, fill: color },
      { id: id + '-title', type: 'text', x: 56, y: 96, text: title, fontSize: 84, fontWeight: 700, color: '#191b22' },
      { id: id + '-note', type: 'text', x: 56, y: 208, text: note, fontSize: 34, color: '#5b5f6b' },
      ...[0.9, 0.65, 0.78].map((share, i): Layer => ({
        id: `${id}-row-${i}`, type: 'rect', x: 56, y: 312 + i * 48,
        width: 768 * share, height: 22, radius: 11, fill: i ? '#dcd8ce' : color,
      })),
    ],
  })),
})

export default defineProject({
  ...viewport, fps: 30, duration: flight.duration, background: '#12141c', layers: [flight.layer],
})
```

`flight.arrivals` holds the frame on which each panel comes to rest. Use it to time sound or panel animation. `flight.regions` holds the panel rectangles. Set `x` and `y` on panels to run the route in any direction.

## Push through several views

Stops without a `hold` keep the camera moving. Zoom changes by equal ratios, so a 1× to 8× push feels even from start to finish.

```ts
import { travelCamera } from '@zgr2575/vanta/kit'

const camera = travelCamera({
  viewport: { width: 1280, height: 720 }, frames: 180,
  stops: [
    { at: 0, x: 640, y: 360, zoom: 1 },
    { at: 60, x: 420, y: 300, zoom: 2.4 },
    { at: 130, x: 310, y: 250, zoom: 8 },
  ],
})
// { id: 'camera', type: 'group', ...camera, children: [...] }
```

`x` and `y` are the scene point in the middle of the frame. A camera can look past the edge of your artwork, so extend the background wherever it might show.

## Combine parallax with a framed capture

```ts depth
import { defineProject, type Layer } from '@zgr2575/vanta'
import { frameScreenshot, lookAt, multiplane, travelCamera } from '@zgr2575/vanta/kit'

const viewport = { width: 1280, height: 720 }
const shot = frameScreenshot({
  id: 'shot', src: 'dashboard.png', source: { width: 1600, height: 900 },
  x: 240, y: 110, width: 800, bar: 32,
})
// Image pixels in, scene coordinates out.
const detail = shot.locate({ x: 1000, y: 160, width: 480, height: 270 })
const camera = travelCamera({
  viewport, frames: 150, drift: { x: 6, y: 4, period: 150 },
  stops: [{ at: 20, x: 640, y: 360, zoom: 1 }, { at: 100, ...lookAt(detail, viewport, 0.7) }],
})
const dots = (id: string, size: number, fill: string, points: [number, number][]) => points.map(([x, y], i): Layer =>
  ({ id: `${id}-${i}`, type: 'ellipse', x, y, width: size, height: size, fill }))

const scene = multiplane({ id: 'set', camera, planes: [
  { id: 'far', depth: 2, children: dots('star', 90, '#263056', [[80, 90], [420, 20], [900, 40], [1130, 300], [120, 520], [700, 610]]) },
  { id: 'product', depth: 0, children: [shot.layer] },
  { id: 'near', depth: -0.15, children: dots('orb', 150, '#ff8a5c', [[60, 540], [1120, 560]]) },
] })

export default defineProject({ ...viewport, fps: 30, duration: 150, background: '#0e1220', layers: [scene] })
```

Lay out every plane as it should look at zoom 1. Depth 0 moves with the camera, 1 is twice as far away, and negative depths are in front. A foreground plane grows quickly on a push. If the camera would pass through one, `multiplane` throws and names the frame.

This is 2.5D: flat planes move and scale by distance. They do not tilt or blur. For a solid object that turns in perspective, use a [mesh](../mesh.md).

The screenshot helper keeps the aspect ratio of the capture and can show only a `crop`. Image corners are square, so keep `bezel` at 0.3 × `radius` or more. Capture at a high enough resolution for your closest view.

## Follow a subject and interrupt the move

Pass the subject's own tracks to the camera. Position and speed carry through each interruption.

```ts
import { followSubject } from '@zgr2575/vanta/kit'

const parcel = { x: { keyframes: [[0, 200], [180, 2600]] as [number, number][] }, y: 360 }
const camera = followSubject({
  viewport: { width: 1280, height: 720 }, fps: 30, frames: 240,
  subject: parcel, zoom: 1.3, lead: 0.2,
  interrupts: [{ at: 70, frames: 45, x: 1300, y: 900, zoom: 2 }],
})
```

`subject` is the center of the object. The camera trails a steady subject by about 0.4 × `settle` seconds. Raise `lead` to offset that or to leave space ahead of the motion.

## Idle drift

Every camera helper takes `drift`. It starts from zero, stays within the pixel amounts you give, and repeats every `period` frames. For a loop, make the scene duration a multiple of the period. Keep it below about 8 pixels, and leave it out while people need to read small text.
