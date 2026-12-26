# One timeline, two exports

[Watch Vanta's export](https://github.com/zgr2575/vanta/releases/download/v0.1.0/Vanta-Showcase-vanta.mp4)
or [watch Remotion's export](https://github.com/zgr2575/vanta/releases/download/v0.1.0/Vanta-Showcase-remotion.mp4).

The film explains the [six-second agent experiment](../ident). This page
measures a different workload, **exporting the entire 36-second film**.
The picture includes the two independently rendered clips, the timing chart,
text, group transforms and vector graphics. Each implementation receives the
same JSON timeline. Vanta paints with Skia. The [Remotion implementation](remotion.jsx)
uses React, CSS, SVG and OffthreadVideo.

| Final picture export | Vanta | Remotion |
| --- | ---: | ---: |
| Elapsed time | 7.33 s | 22.46 s |
| CPU time, including children | 29.91 s | 112.69 s |
| Peak committed memory | 1.50 GiB | 3.46 GiB |
| Whole-board GPU utilization, mean | 0.55% | 0.62% |

These are [single measurements](results.json) from the final edit, Vanta
first, after rehearsals. Both ran on the same Windows 11 Core i9-14900K and
RTX 5060 Ti machine with Node 24.14.0. Both CLIs encoded 1,080 frames at
1920 × 1080, 30 fps, H.264 CRF 18, veryfast. The time includes CLI startup
and excludes scene preparation and the common soundtrack mux. The timing
for each version covers the entire process tree. CPU time counts parallel
threads, so it can exceed wall time. GPU observations include all activity
on the board, sampled roughly every 100 ms. The starting loads differed.
Neither export used hardware H.264 encoding.

The finished videos have the same 36-second stereo AAC soundtrack. Its
original instrumental score was generated with OpenAI Sound. The decoded
pictures have mean SSIM 0.967 across all 1,080 frames. Text position,
antialiasing and color conversion vary between engines.

## If you render it again

On this machine a separate Vanta run with `--cache` took 14.37 seconds
inside the renderer to populate 18 chunks and the finished MP4. Seven
unchanged repeats in fresh CLI processes took 102.35, 104.58, 90.41, 110.11,
95.35, 99.16 and 97.56 ms. The **99.16 ms median** includes startup, reading
the input, checking content hashes and copying the finished movie. Each file
matched the initial cached export by SHA-256. An exact cache hit skips drawing
and encoding. It measures retrieval speed. Use the fresh render times above
to compare engines.

## Recreate the picture

Install the root and benchmark dependencies as described in [the benchmark
guide](../README.md). Run the following from `bench` with Node 24. Make an
empty directory at `out/public` for the first Remotion job. The generator
uses the checked-in timings so your exports reproduce the reported numbers.
See [the trial](../ident) to measure the logo on your own machine.

```sh
node showcase/film.mjs
node ../dist/src/cli.js render ident/vanta.ts -o out/showcase/public/vanta.mp4
node node_modules/@remotion/cli/remotion-cli.js render ident/remotion.jsx Ident out/showcase/public/remotion.mp4 --public-dir=out/public --crf=18 --x264-preset=veryfast --muted
node ../dist/src/cli.js render out/showcase/scene.json -o out/showcase/vanta.mp4 --preset veryfast --crf 18 --mute
node node_modules/@remotion/cli/remotion-cli.js render showcase/remotion.jsx Showcase out/showcase/remotion.mp4 --public-dir=out/showcase/public --crf=18 --x264-preset=veryfast --muted
```

On Windows with an NVIDIA card, use [measure.ps1](../measure.ps1) with
`-Program node`, the corresponding argument array from [results.json](results.json),
the benchmark directory as `-WorkingDirectory`, and a fresh `-OutputFile`.
The two picture renders are silent. The original audio is in both release
videos and can be copied to the new picture with FFmpeg.
