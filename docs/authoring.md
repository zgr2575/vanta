# Author a video

A project has a canvas, a frame rate, a duration in frames and a list of layers.
The picture at frame 42 depends on the project and its assets. You can ask for
frame 42 directly, even if you haven't drawn frame 41.

Start with [title.json](../examples/title.json) or import the package in a
TypeScript file.

```ts
import { defineProject, tween } from '@zgr2575/vanta'

export default defineProject({
  width: 1280, height: 720, fps: 30, duration: 90,
  background: '#101522',
  layers: [{
    type: 'text', id: 'city', text: 'Portland', fontSize: 72,
    x: tween(60, 110, 24, 'out'), y: 310, color: '#fff',
  }],
})
```

For JSX, use both pragmas at the top of [orbit.tsx](../examples/orbit.tsx).
Function components return data. A `<movie>` takes project settings and its
children become the layers. A `<text>` takes its string as children. The
[React adapter](../extras/react) supports React context and synchronous hooks.
The separate [HTML renderer](../extras/html) pre-renders a CSS shot as a clip.

## Layout

All coordinates and dimensions are pixels. The origin is the top left of the
parent. Draw order is array order. Every layer needs a unique string `id`.
Use the [TypeScript definitions](../src/types.ts) for completion and the
[JSON schema](../src/project.schema.json) for editor validation. The loader
also checks layer-specific fields, unique ids and increasing keyframe times.

| Layer | Settings |
| --- | --- |
| `rect`, `ellipse` | Required `fill`. Optional `stroke`, `strokeWidth` and rectangle corner `radius`. Use `transparent` for an outline. |
| `path` | [SVG path data](vectors.md), gradient fills and animated stroke reveals. |
| `mesh` | A [perspective box, card or convex solid](mesh.md) with animated depth and rotation. |
| `group` | `children` inherit the coordinate system. Set `clip: true` to crop to the group box. Opacity applies to the composited group. |
| `text` | Required `text`. Defaults to white 32 px sans-serif, left aligned, with a line height of 1.2 times the font size. `lineHeight` is in pixels. Use `width` with `align` or `wrap: true`. |
| `image`, `video` | Local `src`. Use `fit` of `cover` (default), `contain` or `stretch`. |

A box fills its parent by default. Text uses its measured size. A layer with
a nonpositive width or height is invisible. `rotation` is in degrees,
`scale` is uniform, and both act around the box center. `opacity` runs from
0 to 1. A project without a background starts black. Choose an opaque
background for H.264.

Use `fonts: [{family: 'Display', src: 'fonts/display.ttf'}]` and reference the
family in `fontFamily`. Each declared family maps to one font file. Missing
glyphs and undeclared families can depend on fonts installed on the host.
Use the same font files and system environment on every render machine.

## Time

A three-second project at 30 fps has `duration: 90`. Frame zero is visible.
Frame 90 is outside the movie. A layer with `start: 12, duration: 5` appears
on frames 12 through 16 of its parent. Omitting `duration` lets a layer last
to its parent's end. Video and audio `trim` offsets use seconds.

For any numeric property typed as `Scalar`, give a number or a list of
`[frame, value]` pairs relative to the layer's own start.

```json
{ "keyframes": [[0, 24], [12, 36], [60, 38]], "ease": "out" }
```

The first and last values hold outside the range. Choose `linear` (default),
`in`, `out`, `inOut` or `step`. The smooth presets use cubic curves.

- `tween(a, b, frames, ease, delay)` builds two keyframes. It defaults to `inOut`.
- `sample(value, frame)` evaluates a scalar at a local frame.
- `animate(count, f => ...)` bakes a custom function into keyframes. See
  [swell.ts](../examples/swell.ts) for a seamless cycle.
- `spring(seconds, stiffness, damping)` evaluates a damped oscillator. Use
  `animate(60, f => 90 * spring(f / 30))` to animate a rotation.
- `sequence(id, start, duration, ...layers)` creates a group.
  `crossfade([a, b], 12)` schedules groups consecutively with a 12-frame overlap.
  Supply an opaque background in each group to fade between entire scenes.
- A plugin is a function from project to project. Pass one or more after the
  settings in `defineProject(settings, pluginA, pluginB)`. Functions run in
  order at authoring time. Return plain scene data that workers can clone.

## Footage, voice and subtitles

Paths resolve from the project file. A video holds its final image when the
layer runs beyond the source. Clip sound is off by default. Use a positive
`volume` on a video with an audio stream, or define separate tracks in `audio`.
Audio track volume defaults to 1. Mixing adds signals without normalization.
Leave headroom when tracks overlap.

Use `vanta check shot.json --media` to check stream types and trim ranges
before a long export. `await mediaDuration(path)` gives the source duration
in seconds. `await probeProject(project, baseDir)` returns media issues.
For small embedded clips, `decodeSize: 'display'` can reduce memory and
frame transfer by downsampling the footage before sending it to Skia.

```ts
import { readFileSync } from 'node:fs'
import { captions, defineProject } from '@zgr2575/vanta'

const subs = readFileSync(new URL('./dialogue.vtt', import.meta.url), 'utf8')
export default defineProject({
  width: 1280, height: 720, fps: 30, duration: 300,
  layers: [
    { type: 'video', id: 'lake', src: 'lake.mp4', trim: 2 },
    { type: 'rect', id: 'band', y: 560, height: 160, fill: '#000c' },
    ...captions(subs, 30, {
      id: 'line', x: 100, y: 580, width: 1080, height: 120,
      align: 'center', wrap: true, fontSize: 42,
    }),
  ],
  audio: [{ src: 'voice.wav', start: 15, volume: 0.85 }],
})
```

`captions` reads plain text cues from SRT or WebVTT. It preserves authored
line breaks. Styles, cue markup and speaker positioning are outside its scope.

## Use from Node

```ts
import { dirname, resolve } from 'node:path'
import { loadProject, renderRange, still } from '@zgr2575/vanta'

const file = resolve('shot.tsx')
const project = await loadProject(file)
const png = await still(project, dirname(file), 0)
await renderRange(project, dirname(file), 'cut.mp4', { start: 0, end: 30 })
```

Call `validateProject` first if you built data outside the loader. For tight
loops without video, `await prepare(project, baseDir)` loads fonts and images
once. Its `draw(frame, undefined, true)` returns a reusable canvas, bounds and
issues. Copy pixels before another draw. Use `still` for a PNG including video.
Choose a separate destination file for output.
