# Direct attention in interface explainers

These helpers turn motion decisions into ordinary Vanta keyframes. Scenes stay
seekable, JSON-safe and identical on every worker. See
[focus.ts](../examples/focus.ts) for a complete eight-second approval flow.

| You want to | Use |
| --- | --- |
| Move once with a chosen feel | `tweenWith` and `easings` or `cubicBezier` |
| Move the view to part of the interface | `focusCamera` |
| Redirect something before it lands, or make it trail | `follow` |
| Pin an overlay to a point inside the camera | `toScreen` |

## Shape a move

```ts
import { cubicBezier, easings, tweenWith } from '@zgr2575/vanta'

const panel = {
  x: tweenWith(24, 0, 18, easings.enter),
  opacity: tweenWith(0, 1, 10, easings.enter),
}
const brand = cubicBezier(0.25, 0.7, 0.2, 1)
const card = { y: tweenWith(80, 0, 20, brand, 12) } // starts at frame 12
```

Arguments are `from, to, frames, ease, delay`. Use `enter` for arrivals,
`travel` for cursors and cameras, and `exit` for departures. `accent`
overshoots, so save it for one small element. Any `(progress) => number` that
starts at 0 and ends at 1 works, as do Vanta's named eases.

## Focus a named rectangle

Name the parts of the interface once, in scene pixels. TypeScript checks the
names in `to` and `from`.

```ts
import { focusCamera, type Group } from '@zgr2575/vanta'

const camera = focusCamera({
  viewport: { width: 1280, height: 720 },
  regions: {
    filters: { x: 72, y: 120, width: 420, height: 90 },
    total: { x: 860, y: 180, width: 300, height: 160 },
  },
  moves: [
    { at: 30, frames: 36, to: 'filters', maxZoom: 2 },
    { at: 110, frames: 36, to: 'total', padding: 100 },
    { at: 190, frames: 40, to: 'stage' },
  ],
})
const scene: Group = { id: 'camera', type: 'group', ...camera, children: [/* interface */] }
```

- Spread the whole result. Its width and height set the scale origin. Don't add
  another `scale`, `x`, `y` or rotation to the same group.
- `at` is relative to the camera group's start. Moves can touch but not overlap.
- Between moves the view holds exactly. Zoom and pan share one path, so points
  move in straight lines on screen and stop together.
- `stage` is the full view. Pass a `stage` size if the scene is larger than the
  viewport.
- The camera stays inside the stage by default, so a region near an edge may
  sit off center. Set `keepInside: false` to center it over the background.
  An overshooting ease can still pass an edge, so avoid `accent` here.
- `maxZoom` defaults to 3. Text and shapes stay sharp. Supply screenshots with
  enough pixels for the closest view.

Keep captions outside the camera group. To attach one to the interface without
scaling it, bake its screen position:

```ts
import { animate, toScreen } from '@zgr2575/vanta'

const anchor = { x: 1010, y: 180 }
const badge = {
  x: animate(240, f => toScreen(camera, anchor, f).x),
  y: animate(240, f => toScreen(camera, anchor, f).y),
}
```

## Follow a changing target

A tween restarts from rest when its destination changes. `follow` keeps its
position and speed. It is critically damped, so it doesn't bounce when released
from rest. A fast reversal still carries a little momentum.

```ts
import { follow } from '@zgr2575/vanta'

// Selection passes row two on its way to row three.
const selectionY = follow(
  { keyframes: [[0, 176], [48, 268], [54, 360]], ease: 'step' },
  { fps: 30, frames: 240, settle: 0.4 },
)

// A button gives under a click, then recovers.
const press = follow(
  { keyframes: [[0, 1], [128, 0.95], [132, 1]], ease: 'step' },
  { fps: 30, frames: 240, settle: 0.2 },
)

// A label trails a moving card.
const labelX = follow(cardX, { fps: 30, frames: 240, settle: 0.3 })
```

Use `ease: 'step'` for a list of destinations. The response starts on the next
frame. Other tracks are followed continuously, trailing by about 0.3 × `settle`
seconds at constant speed. `settle` is the time to come within 1% from rest:
try 0.2 for a press, 0.4 for a selection and 0.8 for a meter. Set `frames` to
the layer duration; the last value holds after it.

## Plan a shot

1. List the beats in one object: cursor leaves, camera arrives, click, result.
2. Start the cursor before the camera so the viewer knows why the view moves.
3. Let the camera settle before the click. Hold the result long enough to read.
4. Give each beat one main move. Return to the stage to show the outcome in context.

Then review what you made:

```sh
vanta check focus.ts
vanta sheet focus.ts -o sheet.png --count 12
vanta strip focus.ts --at 90 -o move.png
```

A close-up crops nearby interface text, so `check` can report `text-overflow`
and `offscreen` for layers the camera leaves behind. Confirm that each one is
outside the focused region. Fix any warning about text inside it.
