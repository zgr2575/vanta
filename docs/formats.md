# Choose an export format

The output filename selects the encoder in both `vanta render` and
`renderRange()`. A normal export keeps the original frame rate, dimensions
and duration. All formats accept `--workers` and `--mute`.

| Extension | Picture | Sound | Use |
| --- | --- | --- | --- |
| `.mp4` | H.264, 4:2:0 | AAC | Share a finished video. Use even dimensions and an opaque background. |
| `.webm` | VP9, 4:2:0 with alpha | Opus | Composite an overlay in a compatible player. |
| `.mov` | ProRes 4444 with alpha | 24-bit PCM | Hand a shot to an editor. Expect a larger file. |

## Resolution and frame rate

Use `--height 2160` to deliver a 16:9 project at 3840 × 2160, or `--scale 2`
to double both axes. The engine draws the original geometry at output size.
The layout stays in design pixels so text keeps its line breaks. Image and
video detail still depends on source resolution. Scale rounds dimensions
up to even pixels. Use one of height, scale or draft. All three render
settings are also available from Node through `outputProject(project, options)`.
Still, inspect and compile accept height and scale.

`--fps 60` on a 30 fps project samples between the authored keys, doubles
the frame count, and keeps the same running time. Choose a whole multiple
of the source rate up to 240 fps. Step keys stay stepped. This does not
create new motion in imported footage. Frame-rate conversion is available
on render and compile. `--from 2s --to 4s` renders a two-second range,
including the first frame but excluding the last boundary. Numeric frame
indices refer to the output rate. Omit the cache when rendering a range.

## MP4 profiles

| Profile | Color | Default CRF | Best for |
| --- | --- | --- | --- |
| `standard` | Original 4:2:0 conversion | 18 | Fast drafts and matching 0.1.0 |
| `high` | BT.709, 4:2:0 | 15 | Web and player delivery |
| `studio` | BT.709, 4:4:4 | 12 | Graphics with fine colored strokes, text and charts |

High and studio explicitly convert and tag BT.709. They increase file size.
An explicit CRF overrides the profile value. Studio uses x264 High 4:4:4
Predictive. Many hardware decoders and browsers cannot play it directly.
With NVENC use standard or high, which select CQ 19 and 16 respectively.

## Render a transparent overlay

Save this as `overlay.json`. Set the background explicitly. Omitting it gives
you a black canvas, even when the format supports transparency.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 90,
  "background": "transparent",
  "layers": [
    {
      "id": "lower-third", "type": "rect", "fill": "#1a245e",
      "x": 64, "y": 540, "width": 520, "height": 100,
      "opacity": { "keyframes": [[0, 0], [10, 0.85], [79, 0.85], [89, 0]] }
    }
  ]
}
```

```sh
vanta render overlay.json -o overlay.webm
vanta render overlay.json -o overlay.mov
```

The encoder receives straight alpha. Choose straight or unmatted alpha in
your editor if it asks how to interpret the clip. Some video players display
transparent regions as black. Verify the alpha channel in a compositing
application or extract a matte from frame 30 with FFmpeg.

```sh
ffmpeg -c:v libvpx-vp9 -i overlay.webm -ss 1 -vf alphaextract -frames:v 1 matte.png
```

## Encoder requirements

Use an FFmpeg build with `libx264` for MP4, `libvpx-vp9` and `libopus` for WebM,
or `prores_ks` for MOV. Keep `ffprobe` on your PATH when importing transparent
WebM clips. Vanta uses it to pick the VP9 decoder that reads the alpha stream.
Without it, the default FFmpeg decoder may drop transparency.

MP4 and WebM support `--crf` from 0 to 51, with a default of 18. Lower values
favor quality and usually increase file size. MOV uses the fixed ProRes 4444
profile. The `--preset` flag and [cached segments](segments.md) require MP4.

## Fast reviews and hardware encoding

Pass `--draft` to render at half size with even dimensions and the same frame
and audio timing. This saves work in drawing, frame transfer and encoding.
Draft mode sets `decodeSize: "display"` for video layers without an explicit
choice. This asks FFmpeg to reduce oversized footage before transporting
RGBA frames. It considers the largest animated dimensions, parent scale and
fit. This opt-in path can change edge pixels. Use `decodeSize: "source"` for
the full source raster. Review fine lines again at delivery size.

For MP4, `--encoder nvenc` selects NVIDIA H.264 hardware encoding on compatible
systems. It requires an FFmpeg build with `h264_nvenc` and a working driver.
It uses CQ 19 and preset p4 by default. Omit `--crf` and `--cache`. Hardware
encoding changes compression and can start more slowly on short clips.
The default is CPU x264. Compare both on your own project.
