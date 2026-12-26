# Group masks

A group can crop any combination of layers, including images, video, text and nested groups. The clip moves, scales and rotates with the group. Later siblings draw normally.

## Frame a screenshot

```tsx
<group id="screen" x={80} y={60} width={1120} height={600}
  clipRadius={{ keyframes: [[0, 0], [24, 42]], ease: 'out' }}>
  <image id="capture" src="screen.png" fit="cover" />
</group>
```

`clipRadius` enables the box clip on its own. Radius values are pixels, measured in the group's local frame. Zero gives square corners, like `clip: true`. The radius cannot exceed half the shorter side.

## Open an iris over a stationary image

Animate the group box around the center of the frame. Move the image in the opposite direction inside the group so it stays in place.

```tsx
import { tween } from '@zgr2575/vanta'

export default <movie width={640} height={360} fps={30} duration={90}>
  <group id="iris" clipRadius={370}
    x={tween(320, -50, 45)} y={tween(180, -190, 45)}
    width={tween(0, 740, 45)} height={tween(0, 740, 45)}>
    <image id="photo" src="coast.png" width={640} height={360}
      x={tween(-320, 50, 45)} y={tween(-180, 190, 45)} />
  </group>
</movie>
```

## Reveal a texture through an SVG outline

```tsx
<group id="cutout" x={100} y={80} width={400} height={240}
  clipPath="M0 0H400V120C260 60 130 260 0 220Z">
  <image id="paper" src="paper.png" width={480} height={240}
    x={{ keyframes: [[0, -80], [90, 0]] }} />
</group>
```

Supply SVG path data in local pixels, measured from the group's top left. The coordinates keep their original offsets and use the nonzero winding rule. The path stays fixed in the group as its children move. Add `clip` or `clipRadius` to intersect the path with the group's box.

Inspection reports the original layer bounds. Visibility checks intersect those boxes with the mask, so a layer fully inside a cutout can still be flagged as offscreen. A malformed path or a path with no enclosed area reports `invalid-clip-path` during preparation and blocks export.
