# Time a shot

The timing helpers evaluate in local frames. Bake a function into the
project once with `animate` so workers can seek and inspect the scene.

```ts
import { animate } from '@zgr2575/vanta'
import { spline, live, ease, at, logMix, envelope } from '@zgr2575/vanta/kit'

const slide = spline([[0, 40], [17, 120], [40, 280], [76, 280]])
const subject = {
  type: 'rect', id: 'result', fill: '#427cef', width: 80, height: 80,
  x: animate(90, slide), y: 120,
  scale: animate(90, f => logMix(at(f, 0, 40, ease.glide), 0.8, 1.2)),
  opacity: animate(90, f => envelope(f, 0, 90, 8, 12)),
}
const stage = { type: 'group', id: 'scene', ...live(90, { drift: 3, seed: 4 }), children: [subject] }
```

- `spline` precomputes tangents, carries velocity through intermediate
  waypoints and stops at a hold or reversal. Give it strictly increasing times.
- `at(frame, start, frames, ease.out)` maps a move to 0–1. Use `mix` for
  distance or `logMix` for positive magnification.
- `approach` begins moving immediately. `settle` accelerates from rest.
  Each reaches the halfway point after its third argument, in frames.
- `stagger(index, spacing, jitter, seed)` returns a repeatable integer delay.
  `springAt(frame, fps, start, springs.ui)` evaluates a physical response.
- `live` returns x, y, scale and rotation curves. Put them on a separate
  parent so a layout coordinate is not lost. Omit it when the viewer needs
  a stationary reference.
