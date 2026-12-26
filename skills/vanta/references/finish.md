# From approved sections to a scored MP4

Run from the project root. Use the frozen JSON accepted in the last section.
The script requires the matching installed Vanta package or a built checkout,
FFmpeg and ffprobe. Use a fresh output directory.

```sh
node "$SKILL/scripts/finish.mjs" board.json film.json --score sound/score.json --out out/master
```

- Use no audio flag to keep audio already authored in the scene. A score
  **replaces** the audio, including any voice or video sound. Include every
  desired track in that score. For an intentionally silent film, omit the
  score and pass `--silent`. Never silently replace a requested mix with
  silence. If audio is unavailable, describe the limitation.
- Optional `--height 2160`, `--fps 60`, `--encoder nvenc` and
  `--poster 120` select output height, a whole frame-rate multiple, NVIDIA
  encoding and the poster's frame in the original storyboard. The default
  is high-quality CPU H.264 at the design size and frame rate.
- If `vanta native` lists locally built modules, try `--native` on the
  export. Check `native.used` and compare the actual output. The encoder
  flag is independent. Keep ordinary rendering available for portability.
- Finishing checks section approvals, the last frozen scene and the actual
  pixels of earlier approved stills against the assembled timeline. Keep
  review reports in place. Use the [revision procedure](sections.md#evidence-and-revisions)
  for changes. A matching sample does not rule out a change between samples.
- Expect `film.mp4`, `review/report.json`, `review/sheet.png` and
  `review/poster.png`. The response says `watch` because the agent still
  needs to see and hear the final result. For a separately encoded movie
  or a written review log, use [delivery](delivery.md) directly.

## Write a score from the timing plan

Use local original or authorized recordings. Build the arrangement around
the storyboard, then reconcile the timings with the actual edit. Test the
strongest contact first. A click with 60 ms of lead-in should start 60 ms
early so its transient lands with the press. Listen to the extracted audio,
including the start and the last second.

This example has a press 12 frames into a section named `reveal`. Asset
paths are relative to the score file. All other frame numbers are on the
original project clock.

```json
{
  "music": [
    { "src": "score.wav", "volume": 0.55, "fadeOut": 18, "duck": [90] },
    { "src": "voice.wav", "volume": 1, "enterAt": 15, "fadeOut": 3 }
  ],
  "cues": [
    { "section": "reveal", "at": 12, "src": "press.wav", "leadMs": 60 },
    { "at": 90, "src": "paper.wav", "volume": 0.35 }
  ],
  "normalize": true
}
```

With `section`, `at` counts from that section's first frame. Without it, the
cue is absolute. The remaining fields follow the kit's `mixScore` API. Volumes
are linear gains. The helper defaults to normalization. For more than 64 total
tracks and cues, group related effects into lossless stems first. Keep a dry
voice separate from music until the mix. Never let a copied video clip bring
a second soundtrack into the output by accident.
