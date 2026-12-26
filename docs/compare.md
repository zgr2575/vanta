# Catch visual regressions

Keep the baseline project and its assets together. Give the candidate its own
directory so a replacement image, video or font can keep the same relative
path. Each project resolves its own files at comparison time. If both point to
one file that was edited in place, the old pixels are lost.

```sh
vanta compare baseline/shot.json candidate/shot.json --strict -o review/worst.png
vanta compare baseline/shot.json candidate/shot.json --at 2s --threshold 8
```

Both projects must have the same width, height, fps and frame count. Vanta
compares full-resolution rendered frames, including decoded video, before MP4
encoding. Audio changes have no effect. Use `vanta diff` to inspect changes to
the authored data, including edits that leave the picture unchanged.

By default Vanta checks the whole timeline and writes only JSON to stdout.
`--at` selects one zero-based frame or a time in seconds rounded to the nearest
frame. A pixel counts once if **any** red, green, blue or alpha channel differs
by more than `--threshold` (an integer from 0 through 255, default 0). At 8,
a difference of 8 passes and 9 fails. With `--strict`, any changed frame sets
exit status 1 and the report remains available on stdout.

## Compare from an agent

Call the [MCP server](agents.md#connect-the-mcp-server) tool `compare` with
the baseline as `file` and the candidate as `other`. Both JSON paths are
relative to the server root. Each project's assets must stay inside that root.

```json
{
  "file": "baseline/shot.json",
  "other": "candidate/shot.json",
  "at": "2s",
  "threshold": 8
}
```

Omit `at` to check every frame. Omit `threshold` for an exact comparison.
The tool returns the JSON report as text and accepts no output path. Use the
CLI to save a heatmap.

## Optional C++ accelerator

On x64, a local Node-API module can compare 16 pixels at a time using
SSE2. It helps most when much of the picture changes. Identical frames
already have a fast byte check. With a nonzero threshold, changed
translucent pixels still use Skia's straight RGBA readback.

From a checkout, run `npm ci`, then `npm run build:native`. This optional
step uses node-gyp, Python and a C++20 compiler. To build the installed
package's copy instead, run the following from your project.

```sh
npm --prefix node_modules/@zgr2575/vanta run build:native
```

The build runs native tests. Start a new CLI or MCP process to pick up the
module. Vanta uses its portable implementation if the module is absent or
incompatible. Set `VANTA_NATIVE_COMPARE=0` before startup to compare behavior
without it. The module accelerates pixel comparisons only. It has no role
in video encoding.

## Read the report

In this example a 16 by 8 scene has two changed intervals. The worst frame
has eight changed pixels, or 6.25% of the canvas.

```json
{
  "framesCompared": 10,
  "threshold": 0,
  "changedFrames": 6,
  "firstChangedFrame": 1,
  "spans": [{ "start": 1, "end": 4 }, { "start": 6, "end": 9 }],
  "worstFrame": 6,
  "maxChangedPixels": 8,
  "maxChangedRatio": 0.0625,
  "bounds": { "x": 8, "y": 3, "width": 4, "height": 2 },
  "affectedIds": ["container", "label"]
}
```

- Each span includes `start` and excludes `end`. Frame numbers stay on the
  project clock even with `--at`.
- `worstFrame` is the earliest frame with the largest changed pixel count.
  `bounds` encloses those pixels, measured from the top left of that frame.
- `affectedIds` lists active layers and groups from either project whose
  screen bounds overlap a changed pixel on the worst frame. These are leads.
  Overlapping layers can appear even when unchanged, and a background edit
  can have no matching layer. Use `vanta inspect candidate/shot.json --at 6`
  to check the layout.
- If all frames pass, the frame indices and bounds are `null`, both maxima
  are zero and both lists are empty.

## Inspect the PNG

With `-o`, the report also includes `heatmap`. The PNG shows three full-size
panels from left to right. The first two show the baseline and candidate.
The third highlights changed pixels in pink against a dim grayscale copy of
the candidate. If every frame passes, the PNG shows the first frame checked
with no highlights. Use a dedicated output path. A successful run replaces
an existing report image.
