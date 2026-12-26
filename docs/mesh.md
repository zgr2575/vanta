# Simple 3D solids

A `mesh` layer draws one small convex solid in perspective, with flat shading from a fixed light at the upper left. It suits a turning box, card or gem. Most scenes don't need one.

```sh
npm run vanta -- render examples/mesh.json -o out/facet.mp4
```

```tsx
import { tween } from '@zgr2575/vanta'

export default <movie width={640} height={360} fps={30} duration={90}>
  <mesh id="box" x={230} y={90} width={180} height={180} fill="#6ea8fe"
    rotateX={-20} rotateY={tween(-35, 35, 80)} />
</movie>
```

Without geometry you get a box. All of these fields are optional.

| Field | Default | Meaning |
| --- | --- | --- |
| `depth` | smaller of width and height | Size along z, in pixels |
| `rotateX` | 0 | Degrees. Positive values tip the top away |
| `rotateY` | 0 | Degrees. Positive values turn the right edge away |
| `perspective` | 3 × the largest dimension | Camera distance in pixels. Smaller is more dramatic |
| `fill` | `#c8ccd4` | Color or linear gradient, darkened by the light on each face |
| `stroke`, `strokeWidth` | none, 1 | Outline of the visible faces |

Every number in the table can use keyframes. The solid turns about its center. `rotateY` applies first, then `rotateX`, then the usual `scale` and `rotation`, so a spin keeps its tilt. As with other layers, omitted width and height fill the parent. For a shadow, put the mesh in a group with `shadow`.

## Custom geometry

Set `vertices` and `faces` together. Coordinates use any unit, with x to the right, y down and z toward the viewer. Vanta centers them and stretches each axis to the layer's width, height and depth. Each face lists vertex indices in order around its edge. Either direction works.

```json
{
  "id": "pyramid", "type": "mesh", "width": 200, "height": 180, "rotateX": -15, "rotateY": 30,
  "vertices": [[0, -1, 0], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
  "faces": [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [1, 2, 3, 4]]
}
```

A single face makes a card that is visible from both sides. Anything else must be a closed convex solid with flat faces, where neighbors share vertex indices. `check` reports other geometry as `invalid-mesh`.

## Limits

- Up to 512 vertices and 512 faces.
- No textures, smooth shading, cast shadows, adjustable lights or model files.
- Meshes don't intersect. Each is a flat layer in the usual paint order, with its own camera.
- Back faces are never drawn, so a translucent fill shows the background, not the far side.
- The camera stays outside the solid, even if `perspective` is smaller.
- Inspection reports the layer's box. A turned solid can extend past it, so leave some room.
