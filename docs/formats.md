# Choose an export format

The output filename selects the encoder in both `vanta render` and
`renderRange()`. A normal export keeps the original frame rate, dimensions
and duration. All formats accept `--workers` and `--mute`.

| Extension | Picture | Sound | Use |
| --- | --- | --- | --- |
| `.mp4` | H.264, 4:2:0 | AAC | Share a finished video. Use even dimensions and an opaque background. |
| `.webm` | VP9, 4:2:0 with alpha | Opus | Composite an overlay in a compatible player. |
| `.mov` | ProRes 4444 with alpha | 24-bit PCM | Hand a shot to an editor. Expect a larger file. |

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
Media layers still decode at their source resolution. Review final type and
fine lines again at delivery size.

For MP4, `--encoder nvenc` selects NVIDIA H.264 hardware encoding on compatible
systems. It requires an FFmpeg build with `h264_nvenc` and a working driver.
It uses CQ 19 and preset p4 by default. Omit `--crf` and `--cache`. Hardware
encoding changes compression and can start more slowly on short clips.
The default is CPU x264. Compare both on your own project.
