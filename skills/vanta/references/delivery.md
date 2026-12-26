# Check the exported film against the board

Use the finished MP4, after the sound mix and any final transcode. The helper
needs Node, FFmpeg and ffprobe. It reads the storyboard independently of the
section progress file, so it also works with a written review log.

```sh
node "$SKILL/scripts/delivery.mjs" board.json final.mp4 --out out/delivery-1
```

Pass the same `--height` and `--fps` as the render when they differ from the
board. For example, a 1080p30 board can produce a UHD60 master.

```sh
node "$SKILL/scripts/delivery.mjs" board.json master.mp4 --height 2160 --fps 60 --poster 45 --out out/delivery-2
```

1. Read `report.json`. The helper checks the picture size, square pixels,
   average frame rate, duration and decoded frame count. It checks the first
   audio track for a signal and compares its start, end and decoded sample
   length with the picture. It allows a frame of timing error up to 50 ms or
   one AAC packet of padding. A missing track or peak below −70 dBFS fails.
   Use `--silent` only for an intentionally silent film. Audible exports then fail.
2. Open `sheet.png`. Read across each row. `sheet.cells` identifies the section
   and frame for every image. The sheet includes frame zero, the last frame
   and the representative frame of each section, falling back to its midpoint.
   Confirm that the opening sets up a specific question, the result answers
   it and the invitation stays readable at the end.
3. Inspect `poster.png` at full size. The default is the campaign proof,
   then the hook payoff, then the middle section. To choose a stronger frame,
   supply `--poster` in zero-based **board frames**. At double the board rate,
   board frame 45 maps to output frame 90.
4. Play the actual file through and listen on the intended device. Check the
   cuts, contact sounds, spoken claims and final fade. The checker cannot
   tell whether audible sound is the right mix or whether the images match
   the story. Keep the [scene review](review.md) for inspecting individual layers.

Use a new output directory for each attempt. The command exits nonzero on
failure and records a diagnostic in the report when a media check fails.
The sheet supports up to 60 sections. Check separate reels against their
own boards for longer productions.
