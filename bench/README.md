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

## Compare two Vanta builds on your footage

Run these commands from the repository root. Use a frozen JSON project with
the media next to it. Pick a range where several clips are visible. The
example below looks at frame 732 inside the interval from 692 through 751.

```sh
npm ci
npm install --prefix out/baseline --no-save https://github.com/zgr2575/vanta/releases/download/v0.5.0/zgr2575-vanta-0.5.0.tgz
node bench/media.mjs film.json --baseline out/baseline/node_modules/@zgr2575/vanta/dist/src/cli.js --from 692 --to 752 --at 732 --full
```

The [media runner](media.mjs) times a still, a strip, a selected range
and optionally the entire movie. It starts a fresh CLI for every sample,
warms each case once, then alternates build order over three measured
rounds. MP4s use high quality, no audio and no segment cache. The default
encoder is x264. Use `--encoder nvenc` for a separate NVIDIA run. Each
case must produce identical file hashes across builds and repetitions.
Results include the input hash, media module hashes and individual times.
Keep results from single clips separate from those with parallel decoders.

For [Switch](../docs/switch.md) we tested Vanta 0.5.0 and the parallel
reader on Windows 11 with an i9-14900K, RTX 5060 Ti, Node 24.14 and FFmpeg
8.1. These are three-run medians at 1080p30 with NVENC for the two MP4s.
Every corresponding file was byte-identical. [Raw samples](parallel-samples.json)

| Operation | 0.5.0 | Parallel reads |
| --- | ---: | ---: |
| Still of the 12-video grid | 4.61 s | 1.05 s |
| Seven frames from the grid | 4.18 s | 1.00 s |
| Grid export, 60 frames | 4.62 s | 2.01 s |
| Complete picture, 1,320 frames | 37.99 s | 36.71 s |

Most of the film has at most one active video. The larger win on the grid
comes from starting several independent reads together. The size of that
win depends on process startup, the clips, storage and available cores.

## Time pixel comparisons

Run `npm run build:native` on an x64 checkout, then
`node bench/compare.mjs`. This [separate test](compare.mjs) measures the
complete `compare()` operation on four animated frames, including drawing.
It checks equal results with the C++ accelerator on and off. It reports
five paired runs after warmup for each frame size and change pattern,
including identical frames and a translucent fallback. It excludes the
CLI, heatmap, video decoding and encoding. See [build requirements](../docs/compare.md#optional-c-accelerator).

In the [same machine's comparison runs](parallel-samples.json), the C++
path took 155 ms against 347 ms for the dense four-frame 4K case. The
translucent threshold case fell back to Skia and took 199 ms against
180 ms. Check the change pattern that matters to your project.
