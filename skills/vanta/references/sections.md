# Storyboard first, then one section at a time

**Before building any scene, write the entire storyboard.** Start from what
the viewer should understand. Give each section one clear focus, the change
to follow, the visible result and a handoff to the next shot. For the last
section, describe the closing hold or return to the first frame.

Save the board as JSON. This example defines two sections of a four-second
film. Keep the same format and clock in the scene.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 120,
  "hook": {
    "audience": "Passenger trying to catch train 214",
    "firstFrame": "Train 214 is boarding. Platform 6 is selected.",
    "stakes": "The platform changes just before departure.",
    "question": "Which platform should the passenger head to?",
    "payoff": "change"
  },
  "sections": [
    {
      "id": "find", "start": 0, "end": 45,
      "focus": "Train 214 in the departures list",
      "action": "Underline the destination, then extend the line to platform 6.",
      "result": "The viewer can locate train 214 and its original platform.",
      "transition": "Keep the row fixed as the platform changes."
    },
    {
      "id": "change", "start": 45, "end": 120, "representativeFrame": 57,
      "beats": [49, 51, 95],
      "focus": "The platform cell on the same row",
      "action": "Replace 6 with 6 → 9 and add the label New platform.",
      "result": "Train 214 and new platform 9 remain legible together.",
      "transition": "Hold the completed row through the last frame."
    }
  ]
}
```

Use a [hook](hooks.md) for new films. The helper also enables the opening
review automatically for campaign boards without a hook, using the
campaign's audience and proof section. Existing noncampaign boards without
a hook keep their original workflow. An explicit hook must name an existing
payoff section. `representativeFrame` is optional.
If a camera move deliberately leaves part of the scene outside the image,
you may add `"intendedCrops": ["previous-row"]` to that section in the board.
Only those named layers can cross the visible frame or clip edge. The checks
still record their warnings, and unintended overflow inside a text box,
contrast problems and missing assets still block progress. Inspect all
declared crops visually, especially through the incoming cut.
Width and height are integers from 1 to
16,384 pixels. Use even dimensions for MP4. The frame rate is greater than
zero and at most 240. Duration is an integer from 1 to 2,147,483,647 frames.
Sections have unique string IDs. All five strings per section must contain
text. Each interval includes the integer start frame and excludes the end.
Begin at zero, leave no gaps or overlaps and end at the full duration.
Even a one-frame section is valid.

Pick an optional `representativeFrame` for a moment that needs extra scrutiny,
such as the first readable frame after the platform changes. Use a zero-based
integer on the project clock, at least `start` and less than `end`. In the
second section above, frame 57 falls 12 frames after the cut.

Use `beats` to flag moments that routine samples could miss. In this example,
check the old number at frame 49, its replacement at 51 and the reading hold
at 95. Choose up to five distinct **project frames** per section. The same
interval rules apply. Each beat gets a strict check, a still and a strip
with up to three neighbors on each side. Identical samples are drawn once.

When a campaign names a capture, the reviewer checks that a matching image
or video has positive opacity and visible bounds at the proof frame, after
parent transforms and clipping. A declared crop cannot excuse hidden proof.
Verify the depicted state and any overlapping layers by eye.

## Work through the board

The optional helper uses Node 22.18 or newer. Commands below run from the
repository root. When copying the skill, keep the scripts directory intact
and substitute the installed script path. By default `review` uses the
compiled Vanta API when available, loading the scene once for all strict
checks, frames and strips. Pass `--cli path/to/dist/src/cli.js` to run
each command through that CLI.

1. Validate the board and read the active section. This command writes nothing.

   ```sh
   node skills/vanta/scripts/sections.mjs board.json next
   ```

2. Build **only that section** in `film.json`. Use the full planned duration
   from the start. Leave later layers out until their turn. For TypeScript
   or JSX, compile a fresh JSON scene after each change. Keep asset paths
   relative to the JSON scene. Capture evidence in a **new** directory.

   ```sh
   node skills/vanta/scripts/sections.mjs board.json review film.json --out out/find-1 --play
   ```

3. For the opening, watch `opening.mp4` on mute first. Inspect `opening.png`
   and match its frames to `report.json`. These two files require FFmpeg.
   The preview never includes unbuilt sections. For every section, open
   each full-size PNG and read every strip in order. With `--play`, watch
   `play.mp4` at normal speed to judge pacing and the incoming join. This
   optional muted draft includes up to half a second of the preceding
   section and stops at the active section's exclusive end. The `play`
   record in the output and report includes the project `start`, `end`,
   filename and SHA-256 hash. Add `play.start` to a local playback frame
   number to find its project frame.
   The helper runs strict checks and draws the first, middle and last frames
   plus any representative or beat frames. It samples consecutive frames
   around the midpoint and ending. A representative frame adds a strip with up
   to three neighbors on each side, clipped to its section. From the second
   section onward it includes up to three frames
   of the previous ending and four of the incoming shot. These are samples.
   Check other critical frames yourself, especially fast moves and captions.
   Vanta still validates the scene format and its referenced files globally.

4. Compare the evidence against the four storyboard decisions. Can you follow
   the focal object, read the result, and see the join without a jump?
   **Fix failures before continuing.** Repeat the review in a fresh directory,
   such as `out/find-2`. Reread the evidence. A clean report does not advance
   the board.

5. Only after inspecting the latest successful pass, record what you actually
   verified. Use your own observations and the correct report path.

   ```sh
   node skills/vanta/scripts/sections.mjs board.json accept out/find-1/report.json --note "The underline reaches platform 6 by frame 44." --hook-note "At frame 0 train 214 is boarding. The passenger needs to know which platform to go to now."
   ```

   Omit `--hook-note` for subsequent sections. Read `revisitHook` at the
   payoff and at final review, and verify the promised answer in the picture.
   The response identifies the next section. Repeat from step 2. The final
   response has `stage` set to `final-review`. [Finish the approved film](finish.md)
   with the last frozen JSON, then run the [film review](review.md) and
   check its sound, picture and joins.

## Evidence and revisions

Keep the local `board.json.progress.json` file beside the board and leave it
out of version control. It records accepted IDs, notes and report paths,
plus the latest pending review. Use one reviewer at a time. Acceptance
requires the current section's successful report, unchanged scene JSON,
matching evidence (including `play.mp4` when requested) and a nonempty note.
The opening preview, contact sheet and separate hook note are required for
a hook or campaign. For an older
campaign accepted without that note, archive its progress file and review
the opening again. Apart from the pinned campaign capture or reconstruction
reference, asset contents are outside the scene fingerprint. Rerun review if
a source file or font changes.

If you revise the storyboard or change previously accepted work, preserve
the earlier reports, move the progress file aside and restart with `next`.
The record helps resume work. It cannot determine whether someone watched
the film or whether the creative decisions succeeded.
