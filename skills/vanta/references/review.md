# Review a shot

Run from the project root with Node 22.18+ and a built Vanta. Use only trusted
projects, media and CLI files. Code scenes execute during both check and
compile. Keep their inputs and random seeds stable. Use a fresh or empty
output directory for each pass.

```sh
node skills/vanta/scripts/review.mjs shot.tsx --out out/pass-1
node skills/vanta/scripts/review.mjs shot.tsx --out out/pass-2 --beats 0,30,75
node skills/vanta/scripts/review.mjs shot.tsx --out out/final --movie out/shot.mp4 --loop
```

For an installed skill, substitute its actual script path. The helper looks
in the skill's Vanta checkout or package, then under the current project's
`node_modules/@zgr2575/vanta`. When the compiled API is available it checks
JSON and samples the frozen scene in one process. Code scenes still run in
separate CLI processes for check and compile. Pass `--cli path/to/dist/src/cli.js`
to run every command through that CLI, including wrappers. FFmpeg is needed
for video layers and movie analysis. The helper never exports a movie.

## Read the evidence

Start with `report.json`. Resolve its artifact paths relative to the report.

1. **Machine checks.** Read `machine.check` and open `check.json` for issue
   locations. Errors stop the run before rendering. Warnings still produce
   images. If a command fails, read `error` and treat the bundle as incomplete.
2. **Story and motion.** Open `sheet.png` first. Identify the subject, the
   change and the ending without reading the source. Open the relevant
   `strip-*.png` in frame order. Each covers up to seven consecutive frames.
   Check the outgoing pose, the cut frame and the incoming pose. Look for a
   missing subject, a one-frame flash or an unexpected change of direction.
3. **Text and framing.** `hints.reading` lists the five fastest text layers
   by words per scheduled second. `reading.json` includes the rest. The
   window ends at the earliest parent or layer out point, exclusive. Fades,
   occlusion, overlapping captions and language affect real reading time.
   `hints.outsideCanvas` flags sampled boxes crossing the frame edge. An
   intentional bleed can be fine. Check `inspect-*.json` for actual bounds
   and diagnostics, including overflow inside groups. Confirm the pixels at
   delivery size, especially over moving footage.
4. **Playback.** With `--movie`, compare the decoded frame count, largest
   changes and longest hold to the edit. With `--loop`, check both endpoint
   strips and compare the movie's seam delta with adjacent movement. Watch
   the actual transition and listen for an audio discontinuity. A delta
   alone cannot establish continuity.

## Target the next pass

Automatic beats sample up to five distinct layer starts and exclusive ends
across nested groups, falling back to the midpoint. They can miss a keyframe
or a transient. Supply one to five zero-based frames with `--beats` to
replace them. Both endpoints are always inspected. Use the frozen
`scene.json` to investigate a specific finding cheaply.

```sh
vanta still out/pass-1/scene.json --at 30 -o out/detail.png
vanta strip out/pass-1/scene.json --at 26 --count 9 -o out/cut.png
vanta diff out/pass-1/scene.json out/pass-2/scene.json
```

Record the frame, layer, observed problem and chosen change. Recheck the
same frames after the edit. Report which images you opened, what you played
and any unresolved warnings. Keep unviewed material explicitly unverified.
