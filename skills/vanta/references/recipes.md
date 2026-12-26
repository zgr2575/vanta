# Vanta recipes

## Lead the camera with the cursor

A dialogue editor wants to check the untreated take. In this fictional
editor, the pointer leads the push and moves aside after bypass. Watch
the output catch up to the input for the same consonant. These levels are
illustrative. An audible comparison would need the actual matched recordings.

Save as `shot.ts`. All event times here use the same 30 fps clock.

```ts
import { defineProject, easings, focusCamera, follow, tweenWith, type Layer } from '@zgr2575/vanta'

const viewport = { width: 1280, height: 720 }
const fps = 30, duration = 90, press = 36
const panel = { x: 290, y: 278, width: 700, height: 164 }
const camera = focusCamera({
  viewport, regions: { panel },
  moves: [{ at: 10, frames: 22, to: 'panel', maxZoom: 1.52 }],
})
const reach = (a: number, b: number, c: number) => ({ keyframes: [
  ...tweenWith(a, b, 27, easings.travel, 4).keyframes,
  ...tweenWith(b, c, 15, easings.travel, 48).keyframes,
] })
const touch = follow({ keyframes: [[0, 1], [press, 0.94], [press + 4, 1]], ease: 'step' },
  { fps, frames: duration, settle: 0.18 })
const meter = (id: string, y: number, initial: number): Layer[] => [
  { id, type: 'text', text: id, x: 246, y, fontSize: 20, color: '#d1d6d0' },
  { id: id + '-bed', type: 'rect', x: 300, y: y + 6, width: 190, height: 12, fill: '#101211' },
  { id: id + '-peak', type: 'rect', x: 300, y: y + 6, height: 12, fill: '#9adac0',
    width: tweenWith(initial, 164, 9, easings.enter, press) },
]

export default defineProject({
  ...viewport, fps, duration, background: '#151716',
  layers: [{ id: 'desk', type: 'group', ...camera, children: [
    { id: 'insert', type: 'group', ...panel, children: [
      { id: 'surface', type: 'rect', radius: 20, fill: '#282b2a', stroke: '#414744' },
      { id: 'effect', type: 'text', text: 'De-esser', x: 38, y: 36, fontSize: 40, color: '#faf9f2' },
      { id: 'wet', type: 'text', text: 'Active', x: 40, y: 94, fontSize: 25,
        color: '#ffbf62', duration: press },
      { id: 'dry', type: 'text', text: 'Bypassed', x: 40, y: 94, fontSize: 25,
        color: '#d1d6d0', start: press },
      ...meter('In', 32, 164), ...meter('Out', 68, 96),
      { id: 'legend', type: 'text', text: 'Illustrative peak levels', x: 246, y: 108,
        fontSize: 19, color: '#c1c9c4' },
      { id: 'switch', type: 'group', x: 538, y: 50, width: 124, height: 64, scale: touch,
        children: [
          { id: 'track', type: 'rect', radius: 32, fill: '#101211' },
          { id: 'power', type: 'rect', radius: 32, fill: '#ffbf62',
            opacity: tweenWith(1, 0, 6, easings.travel, press) },
          { id: 'knob', type: 'ellipse', width: 52, height: 52, y: 6, fill: '#fffdf7',
            x: tweenWith(66, 6, 10, easings.enter, press),
            shadow: { color: '#0005', y: 2, blur: 5 } },
        ] },
    ] },
    { id: 'tip', type: 'path', x: reach(570, 915, 970), y: reach(515, 366, 475),
      width: 22, height: 30, d: 'M0 0 L21 18 L12 18 L17 28 L12 30 L7 20 L0 26 Z',
      fill: '#101211', stroke: '#fff', lineJoin: 'round', strokeWidth: 2,
      shadow: { color: '#0006', y: 3, blur: 4 } },
  ] }],
})
```

```sh
vanta check shot.ts --strict
vanta strip shot.ts --at 34 --count 9 -o contact.png
vanta render shot.ts --draft --from 0 --to 75 -o reach.mp4
```

Check the approach at 4, camera start at 10, contact at 36, equal peaks
at 45 and clear result at 64. The draft covers frames 0 through 74.
Range exports omit `--cache`.
Use a full-size still to judge type and edges.

- Spread the complete camera transform. Its dimensions set the scale origin.
  Moves use local frames and may touch without overlapping. Use `to: 'stage'`
  to return wide. For a continuous scene, keep this group across sections.
  Start new children and moves at the current boundary or later.
  Keep the stage at viewport size where possible. Limit each place's
  `start` and `duration` to its visible span. Avoid popping layers into view.
- For deliberate edge crossings only, list exact layer ids on the affected
  board section, e.g. `"intendedCrops": ["departing-title"]`. This allows
  only offscreen and text extending past the frame warnings for those ids
  in section review. Inspect both edges throughout the move and record why
  the crop is safe. Fix any lost information. Global strict checks still
  report those warnings.
- Use `easings.travel` between rest poses, `enter` for a quick arrival and
  `exit` to leave. Reserve `accent` for a small flourish away from data.
  For a moving selection, try `follow` with destinations
  `[[0,176],[48,268],[54,360]]` and a settle time of 0.4. It keeps momentum
  through the second change. A step target gets its first response one
  frame later. The example changes the label immediately.
- Keep subtitles outside the camera. For a fixed-size annotation attached
  to a moving detail, import `animate` and `toScreen`. Use a sibling layer
  on the same clock with
  `x: animate(duration, f => toScreen(camera, {x: 890, y: 360}, f).x)`
  and the corresponding y coordinate. Inspect the closest crop.

## Build in depth

Use a native `mesh` for a perspective turn when a physical form explains
the product. A shipping label becoming a parcel can show a change of state.
Skip the effect if a flat diagram explains the point better.

```tsx
<mesh id="parcel" x={230} y={90} width={180} height={180} depth={120}
  fill="#6ea8fe" rotateX={-20} rotateY={tween(-35, 35, 80)} />
```

Import `tween` from `@zgr2575/vanta`. The default is a box. Supply vertices
and faces together for one convex solid or a two-sided card. Leave room for
the turned corners outside the design box. Check the whole turn in a strip.

For a field technician matching a connector, turn the device until the
keyway faces the viewer, hold it, then align the wiring drawing to that
same notch. Use an authorized or original 3D render at the shot's frame rate.
Match lens, light and background before compositing. This example takes
two seconds from a longer clip at 30 fps, starting one second into the file.

```json
{ "id": "socket", "type": "video", "src": "socket-turn.mp4",
  "width": 1280, "height": 720, "fit": "contain", "trim": 1, "duration": 60 }
```

Check the source resolution at the tightest crop. Draw crisp labels above
the clip after the turn. For a UI build, try lifting just the selected plane.
Give its group a soft shadow and the face a short contact shadow in the same
direction. Keep its parent unclipped if the shadow must extend beyond it.
If depth obscures a comparison, flatten the view for the reading hold.

## Carry a detail through the cut

At a cut on frame 90, inspect frames 87 through 93. Match a recognizable
point in screen coordinates at 89 and 90. If moving, preserve its next
step instead of repeating the pose. Try a direct cut before adding a wipe.

For a reveal, place the incoming state in a group with `clip: true` and
`width: tweenWith(1, 700, 18, easings.travel)`. Give the child its full
700 px width so its contents stay still. Set height to include descenders.
A path can draw along a real edge with `strokeProgress` from 0 to 1.
For a loop of N frames, sample angles at `2 * Math.PI * f / N` for
frames 0 through N minus one. Compare the steps on both sides of the seam.

## Keep type and sound in sync

Use `width` and `wrap: true` together. `lineHeight` is pixels. Recompose for
vertical crops and leave room for platform controls. Test actual long labels.
Import SRT or WebVTT with
`captions(source, fps, {id:'sub', x:80, y:530, width:1120})`.

Use authorized audio. Set positive `volume` on a video to include its sound.
The project `audio` list accepts tracks like
`{src:'voice.wav', start:15, volume:0.8}`. Start and duration use frames.
Trim uses seconds. Listen to overlapping tracks for clipping and masked words.

## Verify a revision

Keep baseline JSON and media together. Run `vanta diff old.json new.json`
for authored edits and `vanta compare old.json new.json -o worst.png` for
pixel changes on matching dimensions, fps and duration. Use `--strict` when
no changes are expected. With read-only MCP, call `compare` on JSON within
the root using `{"file":"old.json","other":"new.json","at":"36"}`.
Omit `at` for the whole timeline.

For variants, save `[{"name":"north","overrides":{"title":{"text":"North"}}}]`
for a project with text id `title`. Run
`vanta batch film.json names.json -o out/versions --dry-run`. Check affected
ranges before replacing `--dry-run` with `--cache .vanta`. Review every
changed span and join, including the longest substitution.

For 2160p delivery on a 16:9 canvas use
`vanta render film.tsx --height 2160 --quality high -o out/film.mp4`.
For alpha set `background: 'transparent'` and render WebM or ProRes 4444 MOV.
