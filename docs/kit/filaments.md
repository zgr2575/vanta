# Draw a surface with lines

Use `filaments` to turn a signal, a trajectory or a contour into a family of
animated 3D curves. Sketch the movement of one line first. Decide what the
adjacent lines stand for and how they should follow it.

## Send a pulse down a cable

This 2.4-second loop shows a signal traveling from left to right. The closer
strands are brighter. The pulse travels beyond the edges before the loop
restarts. A different `point` function makes a [turning knot](../../examples/filaments.ts).

```ts
import { defineProject } from '@zgr2575/vanta'
import { filaments } from '@zgr2575/vanta/kit'
const width = 1280, height = 720, frames = 72
const pulse = filaments({
  id: 'signal', width, height, frames, strands: 48, samples: 40,
  point(u, v, t) {
    const x = 2 * u - 1
    const d = x - (t * 4.3 - 2.15) + v * 0.23
    const wave = Math.exp(-7 * d * d) * Math.cos(8 * d + v * 2)
    return [1.48 * x, 0.6 * (v - 0.5) - 0.54 * wave, (v - 0.5) * 0.8]
  },
  style(v) {
    return { stroke: v < 0.5 ? '#96ffdf' : '#419bff', opacity: 0.28 + 0.58 * v }
  },
})
export default defineProject({ width, height, fps: 30, duration: frames, background: '#06171c', layers: [pulse] })
```

## Shape the drawing

- `point(u, v, t)` returns `[x, y, z]` or `[x, y]`. The origin is the center
  of the group. One unit is half its shorter side. Positive x points right,
  y down and z toward the camera. Keep z below `lens` (default 4). At z = 0
  the size stays unchanged. At z = 2 with the default lens it doubles.
- `u` follows a strand from 0 to 1. For a ring set `closed: true` and use
  a periodic formula such as `[Math.cos(2*Math.PI*u), Math.sin(2*Math.PI*u)]`.
  The helper joins the ends smoothly and skips the duplicate sample at 1.
- `v` runs from 0 on the first strand to 1 on the last. A single strand gets 0.
  The renderer paints in that order. Crossings blend according to stroke
  opacity. There is no hidden-surface removal.
- `t` is the local frame divided by `frames`, so a full turn is
  `2 * Math.PI * t`. For a one-way change that must land on the last frame,
  use `t * frames / (frames - 1)` when `frames > 1`.
- `style` can be an object or a function of `(v, t)`. The defaults are
  `{stroke: '#fff', strokeWidth: 1.5, opacity: 0.65}` in design pixels.
  Set opacity to 0 to omit a strand. Keep both callbacks deterministic.

## Control cost

Omit `frames` for a static drawing. Move, fade or rotate the returned group
with ordinary keyframes to animate it cheaply. Use `frames` when the curves
themselves change. That bakes one SVG path for each visible strand in each
frame, timed to the group. Author at the intended frame rate. Exporting at
a higher fps repeats the baked poses.

Start with 24 strands and 32 samples per curve (the defaults). Increase
`samples` for tight bends or a close camera. Increase `strands` to fill out
the surface. One call accepts up to 10,000 curves and 512,000 samples in
total, counting every frame. For longer shots split the action into sections
or repeat a rendered loop. Inspect a short strip at delivery size for moiré
and clipping before committing to a dense field.

## Adapt to the subject

- **Route planner.** Let u interpolate a route, vary the lane with v and
  change the selected route's color when the rider chooses it.
- **Audio editor.** Replace the illustrative cosine with a measured amplitude
  envelope and map t to the actual playhead. Keep editorial decoration away
  from any axis used to read a value.
- **Manufacturing.** Use v for successive cross-sections of a part, close
  each contour around u, then move the camera by rotating the sample points
  in the x-z plane before returning them.
