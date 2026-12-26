# Vanta recipes

Use these after the storyboard is clear. Change the numbers to fit the
section, font and output. Each script or data file exports a single project.

## Make one section searchable

This group starts at movie frame 45. Its marker starts six frames later.
The last keyframe lands on movie frame 75. Frame 105 belongs to the next
section. To test it, inspect 50, 51, 75, 104 and 105.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 120,
  "background": "#111923",
  "layers": [
    {
      "id": "transfer", "type": "group", "start": 45, "duration": 60,
      "children": [
        { "id": "route", "type": "rect", "fill": "#8798ab",
          "x": 200, "y": 358, "width": 880, "height": 4 },
        { "id": "parcel", "type": "rect", "start": 6, "fill": "#ff7744",
          "x": { "keyframes": [[0, 170], [24, 1050]], "ease": "inOut" },
          "y": 330, "width": 60, "height": 60, "radius": 10 }
      ]
    }
  ]
}
```

For fast iteration, edit the same group in place and run
`vanta inspect shot.json --at 75`. If the marker is misplaced, check the
parent transform and local clock before compensating with new coordinates.

## Choose motion for the job

Use these expressions as property values in a trusted TypeScript project.

```ts
import { animate, spring, tween } from '@zgr2575/vanta'

const travel = tween(180, 930, 24, 'inOut')
const arrive = tween(620, 540, 19, 'out', 3)
const press = animate(21, f => 1 - 0.04 * Math.sin(Math.PI * f / 20) ** 2)
const reveal = animate(60, f => spring(f / 30, 144, 24))
const orbit = animate(180, f => 320 + 95 * Math.cos(2 * Math.PI * f / 180))
```

- Use travel when the viewer has time to track a change of location.
  Keep a reference edge visible. A subject that both moves and changes
  size can look like a different object.
- Use arrival when the eye already knows the destination. Show the last
  state long enough to read it. On a dense screen, remove background motion.
- A press belongs on the actual control. Show the target's response quickly.
  When that response is delayed, show progress instead of more clicks.
- For a path reveal, supply an SVG path string as `d`, give it
  `stroke`, `strokeWidth`, `fill: 'transparent'` and animate `strokeProgress`
  from 0 to 1. Preserve the scale of any data being traced.
- A loop needs adjacent samples through the wrap. Avoid repeating the first
  sample at the end. Compare the last step with the two neighboring steps.

## Reveal an edit without losing the subject

Paint the old and new states at identical coordinates. Place the new one
in a group with `clip: true`. Animate only the group width. Set the child
width explicitly so the new state keeps its scale under the mask.
For a hard cut, align a distinctive corner, word or cursor across the join.
If the viewer has to rediscover the object, simplify the transition.

## Text and sound

Use `width` and `wrap: true` together. `lineHeight` is pixels. If a label
overflows, try a shorter accurate phrase or more room before shrinking the
font. Check real descenders and line breaks at full size. For vertical
formats, put copy in a separate region from the action and leave space
for the platform's controls.

Give a video layer a positive `volume` to include its sound. The project
`audio` list accepts local tracks, e.g. `{src:'voice.wav', start:15, volume:0.8}`.
Time starts in frames. Only `trim` is in seconds. The mixer adds overlapping
signals. Listen for clipping, masked words and abrupt endings. Import plain
SRT or WebVTT text with `captions(source, fps, {id:'sub', x:80, y:530, width:1120})`.
Use authorized audio. Silence is appropriate for a silent brief.

## Reuse verified work

For a changed shot, preserve baseline files and media in a separate folder.
Run `vanta diff old.json new.json` for the authored change and
`vanta compare old.json new.json -o worst.png` for visible changes.
The latter needs matching dimensions, frame count and frame rate.

For a list of names, save a JSON array of
`{"name":"north","overrides":{"title":{"text":"North"}}}` entries.
Run `vanta batch film.json names.json -o out/versions --dry-run`. Read the
affected intervals. Then run with `--cache .vanta` instead of `--dry-run`.
Inspect long names and review each changed region.

Use MP4 for normal delivery. Set `background: 'transparent'` and render a
WebM or ProRes 4444 MOV when an editor needs alpha. Caching is for MP4.
