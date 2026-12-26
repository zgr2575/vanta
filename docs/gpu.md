# Direct3D 11 compositor

Vanta can draw dense charts, pixel art and tiled motion graphics on a
Windows GPU. The [wave example](../examples/gpu.ts) moves 7,200 tiles at
30 fps. Each frame uses one instanced draw, then copies RGBA pixels back
to the encoder. The copy and device startup can outweigh the savings on
small projects. The default renderer remains Skia. With `--native`,
Vanta estimates the number of distinct draws in the requested range and
skips device creation for small workloads. This threshold is a heuristic.
Set `VANTA_GPU=1` to try every compatible scene.

## Try it

Use Windows with a hardware Direct3D 11 device supporting feature level
11.0, Python, Visual Studio C++ build tools and a Windows SDK. From a
checkout with the usual Node and FFmpeg prerequisites, run

```powershell
npm ci
npm run build:gpu
node dist/src/cli.js render examples/gpu.ts -o out/wave.mp4 --native
```

The optional build runs a hardware test and prints the adapter name.
The render result lists `gpu` in `native.used` when Direct3D drew frames.
Check `native.fallback.gpu` for a skipped render. The `--native` flag also
opts in to other installed acceleration modules. To request only GPU
drawing in a PowerShell session, set `$env:VANTA_GPU = '1'` and omit
`--native`. Use `$env:VANTA_GPU = '0'` to disable it even with `--native`.

The GPU compositor and video encoder are independent. You can use the
default x264 encoder or select `--encoder nvenc` for a compatible NVIDIA
system. Still frames, inspection and previews continue to use Skia.

## Which scenes qualify?

- Use opaque solid CSS colors or `transparent` for the background and
  rectangle fills. Include at least one opaque rectangle.
- Use whole pixels for x, y, width and height. Each local value must lie
  between −16,384 and 16,384. Animated dimensions and positions can use
  step tracks, linear segments that move an integer number of pixels
  per frame, or integer samples on every frame. For curved motion, try
  `animate(duration, frame => Math.round(position(frame)))`.
- Groups can translate, set default dimensions, clip to a rectangular
  box and have local timing. The compositor accepts up to 32 group levels
  and 65,536 opaque rectangles. Audio tracks are independent.

If any layer needs antialiasing, opacity blending, gradients, strokes,
shadows, rounded corners, rotation, scaling, path masks, fonts or media,
Vanta sends the whole project to Skia. Missing modules and device setup
failures also fall back before rendering starts. A transfer failure after
drawing begins stops the export with an error.

## Measure frame drawing

After building, run `node extras/gpu/benchmark.mjs`. It checks every RGBA
byte against Skia during a warmup pass, then alternates the order of
three timed runs. Each run draws all 90 frames of the 1280 × 720 example
with one renderer, including sampling and readback. The timer excludes
project loading, device setup, worker startup, encoding and disk output.
No segment cache is involved.

On Windows 11 build 26200, Node 24.14.0, an i9-14900K and a GeForce
RTX 5060 Ti, all frames matched. Times below are milliseconds.

| Renderer | Setup, once | Run 1 | Run 2 | Run 3 | Median |
| --- | ---: | ---: | ---: | ---: | ---: |
| Skia | 15.1 | 723.2 | 748.4 | 708.7 | 723.2 |
| Direct3D 11 | 108.4 | 88.0 | 78.8 | 79.2 | 79.2 |

Drawing was 9.1× faster in this specific test. To measure total export
time, render the same project with and without GPU drawing and compare
`elapsedMs` in the CLI output. Parallel CPU workers, encoding and the
amount of work per frame can change the result considerably.
