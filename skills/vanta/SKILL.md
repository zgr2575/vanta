---
name: vanta
description: Build, review and export a video with the Vanta CLI. Use for Vanta scenes in JSON, TypeScript or JSX, including repairs to layout, captions, timing, loop seams and media.
---

# Vanta

Start in the project's directory. Use the local `vanta` binary. In a Vanta source
checkout, run `npm ci` once and use `node dist/src/cli.js` in place of `vanta`.
Run `vanta --help` if a flag is unfamiliar. MP4 output and video layers need FFmpeg.

## Choose a representation

Read the existing file and preserve its format. For a new short scene, start with
JSON. Use TypeScript to turn data into layers, or JSX for repeated components.
Execute only code and media you trust. With a JSON-only MCP connection, ask for
a compiled scene if the code cannot be run locally.

State the purpose of the shot, the output size, frame rate, and intended duration.
For each beat, name what changes and what should still be visible at the end.
A loop needs a natural step from its last frame to its first. Keep a single clock
for movement, scene boundaries, captions and audio.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 90,
  "background": "#17201e",
  "layers": [
    { "type": "text", "id": "title", "text": "Morning tide",
      "width": 1280, "align": "center", "fontSize": 64, "color": "#fff6e0",
      "y": { "keyframes": [[0, 354], [30, 318], [89, 308]], "ease": "out" } }
  ]
}
```

- Use a unique, descriptive id for each layer. Later layers paint over earlier ones.
- Use pixels and zero-based frames. A layer's start is relative to its group.
  Keyframe times are relative to the start of that layer. The end is exclusive.
- Use explicit fonts and asset paths relative to the input file. Supply local
  fonts for reproducible line breaks. Use an even canvas size for MP4.
- Leave space for titles, check the longest label and let a viewer read the result.
  Animate a value from the data. A sequence of unrelated effects can hide the change.

## Review in short passes

1. Save a baseline with `vanta compile shot.tsx -o out/before.json`. For JSON,
   a copy beside the source preserves its asset paths.
2. Run `vanta check shot.tsx --strict`. Fix the reported layer at its first
   failing frame. JSON issues include source locations. Generated layers have
   a path and id. Recheck the full timeline after a local fix.
3. Examine a PNG from `vanta sheet shot.tsx --count 9 -o out/overview.png`.
   Check the opening, each change in subject and the last frame.
4. Use `vanta inspect shot.tsx --at 1.5s` to see measured bounds. Render
   `vanta still shot.tsx --at 45 -o out/detail.png` to check the actual type,
   contrast over footage and occlusion at full size.
5. For a cut at frame 45, use `vanta strip shot.tsx --at 41 --count 9 -o out/cut.png`.
   Read consecutive frames in order. Look for an empty frame, a duplicate
   endpoint or a layer that jumps when its parent changes.
6. Compile to `out/after.json` and run `vanta diff out/before.json out/after.json`.
   Check that only the intended layer ids, positions and settings changed.

With MCP use the read-only `check`, `inspect`, `sheet`, `still`, `strip` and `diff`
tools on JSON. Keep all inputs beneath the configured root. MCP images arrive
inline. The CLI can also write files and export video.

## Finish

Run `vanta render shot.tsx -o out/shot.mp4`, then `vanta motion out/shot.mp4`.
Add `--loop` for loops. Look at changes near the named frames. A cut can be
intentional. A quiet hold can be intentional too. Compare the seam delta with
adjacent movement and inspect both ends when they differ sharply.

Verify frame count and audio streams with `ffprobe -v error -show_streams -of json out/shot.mp4`.
Listen to any mix. Share the output, source, issues that remain, and what you
actually verified. Leave the user's source media intact.
