# Paths, gradients and shadows

The animated route in [Coast Range](../examples/vector.json) uses one SVG path. Try drawing the first half, then the whole trip.

```sh
npm run vanta -- still examples/vector.json --at 50 -o out/halfway.png
npm run vanta -- render examples/vector.json -o out/coast.mp4
```

## Draw a stroke

```tsx
import { tween } from '@zgr2575/vanta'

export default <movie width={400} height={200} fps={30} duration={90}>
  <path id="route" d="M30 155 C90 10 240 210 370 50"
    stroke="#ffd07e" strokeWidth={6} lineCap="round"
    strokeProgress={tween(0, 1, 75)} />
</movie>
```

Pass SVG path data in `d`. Vanta parses it once during preparation. The default position preserves the path's coordinates. Set `x` or `y` to place the corresponding edge of its tight bounding box. Set `width` or `height` to resize the geometry independently along each axis. Stroke width stays constant during resizing. Layer `scale` also scales the stroke.

`strokeProgress` draws a fraction of the outline from 0 to 1. It leaves the fill intact. `lineCap` accepts `butt`, `round` or `square`. `lineJoin` accepts `miter`, `round` or `bevel`. For cutouts in a compound path, set `fillRule="evenodd"`. The default rule is `nonzero`. A path with only a stroke has no fill. A path with neither paint uses black.

## Light and depth

Rectangles, ellipses and paths accept a CSS color or a linear gradient as their fill. Each stop pairs a position from 0 to 1 with a color. Zero degrees runs left to right and 90 degrees runs top to bottom.

```tsx
<rect id="tile" x={24} y={20} width={280} height={100} radius={16}
  fill={{ type: 'linear', angle: 35, stops: [[0, '#ffedbc'], [1, '#fc764f']] }}
  shadow={{ color: '#0006', x: 0, y: 8, blur: 20 }} />
```

Shadow offsets and blur use pixels and default to zero. For a single shadow under several layers, put the shadow on their group. Vanta composites that group into a reusable frame buffer first. A group's clip also clips its shadow.

Inspection reports geometry bounds before stroke and shadow. A horizontal or vertical line uses one pixel on its zero-width or zero-height axis for layout.
