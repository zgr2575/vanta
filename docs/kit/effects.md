# Effects, grounds and depth

These builders return ordinary Vanta groups. They use no browser, blend mode or
extra package, and the result can be saved as JSON.

```ts
import { liftedSurface, lightSweep, travellingBeam } from '@zgr2575/vanta/kit'

const card = { x: 510, y: 290, width: 900, height: 500, radius: 44 }
const layers = [
  liftedSurface('card', { ...card, fill: '#2747e8', level: 7, frames: 24 },
    lightSweep('card-sweep', { width: 900, height: 500, radius: 44, at: 30 })),
  travellingBeam('card-beam', { route: card, frames: 120 }),
]
```

Every layer id starts with the id you pass, so use a different id for each call.
`at` is a frame offset inside the parent. Grounds take `frames`, normally the
scene duration. Bad options throw a `RangeError` while authoring.

## Choose one

| Function | Use it for | Leave it out when |
| --- | --- | --- |
| `lightSweep` | One pass of light over a card, button or mark | The surface holds text being read, or another surface has already had one |
| `halftoneBurst` | The answer to the one press that matters | Nothing on screen caused it |
| `rayBurst` | A launch or impact, from a real point | The scene is calm, or a burst is already playing |
| `travellingBeam` | Active work around a panel, or data along a route | Nothing is running or moving |
| `markReveal` | The closing brand mark, from its own path | The logo has rules against outlining, or is already on screen |
| `liftedSurface` | A card that needs height above its ground | The design is flat, or many cards share the frame |
| `planeStack` | Layers of a system, shown as real slabs | The parts are not layered |
| `halftoneField` | A bold printed ground with a slow swell | Small type crosses the dots. Set `quiet` or omit it |
| `reededGlow` | A saturated stage for one title or object | A busy interface sits in front |
| `arcField` | Structure on a flat brand color | The scene already has fine lines |
| `horizonGrid` | Travel through a technical space | The subject has nothing to do with space or speed |
| `calibrationGrid` | Measurement, alignment and precision | It would be the only idea in the shot |
| `horizonGlow` | A quiet opening or a closing title | The product needs a light ground |

Use one ground and at most one accent in a shot. If the shot reads clearly
without the effect, remove it.

## Details

- `lightSweep` clips to a rounded box. Pass `d` to light an SVG path instead.
  Keep `radius` equal to the surface below it.
- `halftoneField` loops when the scene lasts a whole number of `period`s.
  `quiet` leaves out every dot centered in that area; allow half a `pitch` of margin.
- `travellingBeam` takes `{ x, y, width, height, radius }` or a list of points.
  It loops when `frames` is a multiple of `period`.
- `horizonGrid` and `reededGlow` fade into `ground`. Set it to the color behind
  them. These gradient colors must be `#rgb` or `#rrggbb`, as must `rayBurst`
  colors and the `liftedSurface` shadow and edge.
- `markReveal` expects `d` in the coordinates of its `width` × `height` box. It
  ends as the plain filled mark. Text must be converted to a path first.
- `planeStack` lists its fills from bottom to top. Labels are yours to add.
  Plates cannot carry flat text on their tilted faces.
- `liftedSurface` children use the card's coordinates and are not clipped.

## Cost

Dot fields group thousands of dots into a few hundred paths at most. Beams draw
only the lit part of the route. Large shadows cost the most, so use one
`horizonGlow` or a few `liftedSurface` cards, not dozens.
