# Vanta

Write a scene in **TypeScript, JSX or JSON**. Inspect any frame, then render
an MP4. Skia draws the picture and FFmpeg encodes it. No browser is required.

[![Orbit, a six-second animation of a moon crossing a rotating wireframe sun](https://raw.githubusercontent.com/zgr2575/vanta/main/assets/orbit.png)](https://github.com/zgr2575/vanta/releases/download/v0.1.0/orbit.mp4)

[Watch Orbit](https://github.com/zgr2575/vanta/releases/download/v0.1.0/orbit.mp4)
· [Read its 46 lines of JSX](examples/orbit.tsx)
· [Authoring guide](docs/authoring.md)
· [Agent skill](skills/vanta/SKILL.md)
· [Watch the benchmark](https://github.com/zgr2575/vanta/releases/download/v0.1.0/Vanta-Showcase-vanta.mp4)

## Try it

Install Node.js 22.18 or later and an FFmpeg build with `libx264` on your PATH.
The tests and benchmarks also use `ffprobe`.

```sh
git clone https://github.com/zgr2575/vanta.git
cd vanta
npm ci
node dist/src/cli.js render examples/orbit.tsx -o out/orbit.mp4
node dist/src/cli.js preview examples/orbit.tsx
```

Open the printed local URL. Scrub with the arrow keys, play with Space and
press **I** to inspect a layer. Saving the entry file reloads the scene.
Preview is silent and may skip frames during playback. It reloads changed
relative module imports, images, video and fonts. Save the entry file after
editing arbitrary files read by your own code. Export writes every frame
and mixes audio.

To use Vanta in an existing Node project, install the
[release tarball](https://github.com/zgr2575/vanta/releases/tag/v0.4.0).

```sh
npm install https://github.com/zgr2575/vanta/releases/download/v0.4.0/zgr2575-vanta-0.4.0.tgz
npx vanta --help
```

## A scene you can edit

Save this as `shot.json`. The circle moves for 45 frames, then holds. The
second command gives you the circle's measured position halfway through.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 60,
  "background": "#f4f0e2",
  "layers": [
    {
      "id": "sun", "type": "ellipse", "fill": "#fa4e20",
      "x": { "keyframes": [[0, 140], [45, 900]], "ease": "inOut" },
      "y": 240, "width": 240, "height": 240
    }
  ]
}
```

```sh
npx vanta check shot.json --strict
npx vanta inspect shot.json --at 1s
npx vanta render shot.json -o shot.mp4
```

Layers paint in order. Keyframes use local frame numbers, starting at zero.
Nest layers in groups to share a transform, mask or time range. The
[JSON title](examples/title.json), [TypeScript waves](examples/swell.ts) and
[JSX dial](examples/orbit.tsx) all go through the same renderer.
Draw [paths and gradients](docs/vectors.md), export [transparent WebM or
ProRes overlays](docs/formats.md), or [render a batch](docs/batch.md)
from a list of text and color overrides.

## Build motion from components

The optional `@zgr2575/vanta/kit` entry point exports native scene builders.
They emit ordinary layers and keyframes, so the CLI, viewer and workers all
render the same data. The core runtime needs no browser or React installation.

| What you need | Where to start |
| --- | --- |
| A camera move between real controls | [Camera tracks, framing and parallax](docs/kit/camera.md) |
| An interaction that lands on the right frame | [Cursor, selection, scroll and UI builds](docs/kit/ui.md) |
| Moving controls with attached labels | [Code-driven layout changes](docs/kit/ui.md#animate-the-controls-themselves) · [Example](examples/reflow.ts) |
| Copy that rolls, types or makes room for a new word | [Typography](docs/kit/type.md) |
| A cut carried by a moving subject | [Transitions](docs/kit/turns.md) and [masks](docs/masks.md) |
| A turning device, a folding package or a stack of pages | [3D objects](docs/kit/objects.md) |
| Depth, a moving highlight or a brand reveal | [Effects](docs/kit/effects.md) |
| A custom pace or a brief hold | [Timing](docs/kit/timing.md) |
| A low music bed under a voice and precise contact sounds | [Sound](docs/kit/audio.md) |

Search by job with `node skills/vanta/scripts/library.mjs camera` or inspect
a signature with `node skills/vanta/scripts/library.mjs --show typedText`.
See [third-party notices](THIRD-PARTY-NOTICES.txt) for the motion sources.

## Deliver a 4K film

The renderer draws geometry and text again at the target resolution. The
[camera example](examples/focus.ts) follows a moving selection and zooms
into a named region. See [motion design](docs/motion-design.md) for the API.
When depth helps tell the story, a [mesh layer](docs/mesh.md) can turn and
shade a convex solid in perspective without a browser or GPU.

```sh
node dist/src/cli.js render examples/focus.ts --height 2160 --fps 60 --quality high -o out/focus.mp4
node dist/src/cli.js render examples/focus.ts --draft --from 2s --to 4s -o out/review.mp4
```

Use `high` for a compatible BT.709 deliverable or `studio` to preserve fine
colored edges in a 4:4:4 master. See [formats](docs/formats.md) for playback
limits, scaling and frame-rate rules.

Use the [optional React adapter](extras/react) for context and synchronous
hooks, or [pre-render a local HTML clip](extras/html) for full CSS. The core
has its own layer model and does not run Remotion projects directly.

## Inspect before exporting

Every command below returns JSON. Images go to the output path you choose.

| Command | What to look for |
| --- | --- |
| `vanta check shot.json --strict` | Missing media, clipped text, low contrast and off-screen layers. Strict mode fails on warnings. |
| `vanta check shot.json --media` | Probe streams, source lengths and trims with ffprobe. |
| `vanta inspect shot.json --at 12` | Layer ids, bounds, opacity and text at frame 12. |
| `vanta still shot.json --at 1s -o frame.png` | A full-resolution frame, including video. |
| `vanta sheet shot.json -o sheet.png` | A labeled overview of the timeline. |
| `vanta strip shot.json --at 12 --count 6 -o cut.png` | Six consecutive frames beginning at frame 12. |
| `vanta diff before.json after.json` | Changes in settings, layer ids, order and properties. |
| `vanta compare before.json after.json -o change.png` | [Pixel changes](docs/compare.md), frame ranges, affected area and candidate layer ids. |
| `vanta compile shot.tsx -o shot.json` | The data a worker receives, with rebased asset paths. |
| `vanta motion shot.mp4 --loop` | Holds, large changes and the difference across a loop seam. |

Checks use axis-aligned bounds and sample contrast at the center of text.
They skip contrast over undecoded footage. Motion analysis compares small
grayscale frames, so subtle color changes can go undetected. Review the
actual image before shipping.

The [MCP setup](docs/agents.md) exposes seven read-only inspection tools.
Install the [agent skill](skills/vanta/SKILL.md) in a project with
`npx vanta skill --install .agents/skills`. It starts with a storyboard and
guides the agent through one section at a time. Each section gets its own
stills, strips, diagnostics and review note before the next one begins.
The [opening review](skills/vanta/references/hooks.md) includes a muted
preview, a frame sheet and a separate hook note. The agent revisits the
note when the film delivers on its opening promise.

## Rendering speed

The [release harness](bench/release.md) checks startup, stills, motion,
cache hits and edits from 720p to 4K. The [0.2.0 development run](bench/release-samples.json)
had matching decoded pixels in all 45 comparisons against 0.1.0.
First cache fills were faster at all three resolutions. Single-worker
continuous rendering varied, with slower 1080p and 4K results on this run.

On a Windows machine with a Core i9-14900K, the median time to render a
four-second, 720p moving title was **328 ms** in Vanta, **3,452 ms** in Remotion
and **5,771 ms** in HyperFrames. Each trial launched a fresh CLI and finished
an H.264 file. Startup matters in short jobs. See the [other scenes, versions
and raw timings](bench) before extrapolating to longer projects.

The renderer reuses unchanged frames and decodes clips sequentially.
Use `--draft` for a half-size review or `--encoder nvenc` to try NVIDIA
hardware encoding. The benchmarks use CPU encoding.
Long graphics renders can use up to four workers at 1440p or above and up
to six for complex smaller scenes. Use `--workers 1` to minimize memory. A range with video uses one
worker to avoid repeated seeks. Pass `--cache .vanta` to reuse finished chunks
after an edit. [Split renders](docs/segments.md) can run on separate machines
and join locally with one final audio mix.

For a different workload, [two agents made the same animation](bench/ident).
The six-second shot took a median of 0.439 s to export with Vanta and
3.957 s with Remotion. The report separates authoring, rendering, CPU time,
GPU sampling and estimated machine rental.

## Development

Run `npm test` to build and test the core. See [Contributing](CONTRIBUTING.md)
for the optional packages and benchmark setup. Only open projects and media
you trust. JavaScript and TypeScript execute with your user permissions.

Vanta is released under the [MIT license](LICENSE).
