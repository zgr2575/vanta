# Render timings

This measures the wait between launching a CLI and receiving a finished MP4.
The three clips are short enough that process startup, bundling and browser
launch can account for much of that wait.

Median wall time in milliseconds over [three trials](./samples.json) on
Windows 11 (build 26200), Core i9-14900K, Node 24.14.0, FFmpeg 8.1.

| Scene | Vanta 0.1.0 | Remotion 4.0.551 | HyperFrames 0.10.73 |
| --- | ---: | ---: | ---: |
| Moving title | 328 | 3,452 | 5,771 |
| Bar chart | 314 | 3,492 | 5,981 |
| Caption on video | 1,045 | 4,392 | 6,498 |

On this machine the title and chart took about a tenth as long in Vanta as
in Remotion. Adding video narrowed the gap. Longer compositions and jobs
that reuse an open browser need separate measurements.

The [six-second animation](ident) measures agent turnaround and resource
use separately. The [36-second showcase](showcase) uses a shared timeline
for the two exports. To isolate startup, drawing, transport and encoding
locally, run `node bench/profile.mjs` after the root install. The profile
holds 422 MiB of uncompressed frames so it can replay the same pixels through
FFmpeg without redrawing. Those stages overlap during a normal render.

## Reproduce

Use Node 24, FFmpeg with libx264, and ffprobe. From the repository root run

```sh
npm ci
cd bench
npm ci
npm run bench
```

The benchmark has its own dependencies. Only this installation needs
[Remotion](https://www.remotion.dev/docs/cli/render) and
[HyperFrames](https://hyperframes.heygen.com/guides/frame-sources).
Allow network access for their initial browser downloads. To run just one
engine with five measured trials, use `npm run bench -- 5 vanta`. The videos,
generated projects and raw timings go into `bench/out/`.

## What runs

[scenes.mjs](./scenes.mjs) defines the same pixel coordinates and linear
keyframes for all three renderers. Vanta reads JSON. Remotion renders React
elements and an OffthreadVideo. HyperFrames seeks timed HTML with a frame
source. Both browser renderers use the same CSS. The three cases are a moving
title, 16 growing bars, and a moving caption over a generated FFmpeg test clip.

Each output is 120 frames of 1280 × 720 H.264 at 30 fps without audio.
All engines get CRF 18 and their default concurrency. Vanta and Remotion use
the `veryfast` x264 preset. HyperFrames uses its own encoder settings. Capture,
color conversion and font rendering differ, so the results can differ in size
and appearance.

The runner warms each pair of engine and scene once, then rotates the engine
order each round. Each trial starts a fresh process. Existing browser downloads,
bundle caches and extracted source frames can be reused. Vanta's optional
segment cache stays off. Fixture generation and [verification](./verify.mjs)
are outside the timer. Verification probes the MP4 and checks the first and
last decoded frames for the expected title, bar positions and moving footage.
