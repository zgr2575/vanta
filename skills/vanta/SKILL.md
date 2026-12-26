---
name: vanta
description: Storyboard, build, review and render video in Vanta using JSON, TypeScript or JSX. Use for original motion graphics, product demos, explainers, captions, data videos, video variants and repairs to Vanta timelines.
---

# Direct a video in Vanta

**Storyboard first. Build one section at a time. Review its pixels and motion,
fix it and record the evidence before beginning the next section.** A clean
schema check alone never finishes a section.

Use the installed `vanta` executable or `node dist/src/cli.js` from a built
checkout. Run `npm ci` once in a fresh source checkout. The helper paths below
are relative to this skill's directory. Run commands from the project root,
using the absolute path to a helper when installed elsewhere.

## 1. Storyboard before building

Read the brief, existing source, dimensions, supplied assets and output
constraints. Identify what the viewer should be able to say or do after one
viewing. Use a concrete question such as “Which train moved, and where do I
go now?” Give the answer a visible place in the storyboard.

Write a short board before writing scene code. For a repair, board the
affected section and its joins. For a one-shot loop, a single section with
a seam is enough. Preserve the user's existing planning format when present.
Otherwise use [the storyboard format and progress tool](references/sections.md).

- Mark the first frame and exclusive end of every section. Keep one clock for
  picture, subtitles, sound cues and cuts. Fit the user's duration.
- For each section, describe the opening arrangement, one focal point, what
  moves, the observable result and where the eye should land after the cut.
  Sketch key poses with relative size and position. Set `representativeFrame`
  to the exact frame of the most important action in project time.
- Set the type scale, colors, motion vocabulary and audio intent for the whole
  piece. Ground claims in real inputs. Mark estimates and illustrative data.
- Read [direction](references/direction.md) when choosing what to emphasize,
  deciding how much a viewer can follow or fixing a confusing transition.
  Read [the worked boards](references/formats.md) for a demo, vertical
  explainer, comparison or loop. Borrow the reasoning and adapt the timing.

Review the plan for missing causes, illegible details, overstated results and
unmotivated cuts. Proceed when the board is coherent. Ask for signoff only
when the user requested it or a real missing decision blocks the next step.

## 2. Build the active section only

Start with its most informative frame. At thumbnail size, check what draws
the eye. At delivery size, make sure the text and actual product state can be
read. Then animate into and out of that frame. Keep everything needed to
judge the result on screen together. Let the viewer finish one comparison
before starting a second.

Use a section group with a stable id, start and duration. Keep the final
project duration on the canvas even while later groups are absent. A local
frame zero belongs to that group. Use descriptive ids across the whole file.
Layer order is paint order. Positions are top left in pixels. Rotations use
degrees around the center. Source trim uses seconds. Use paths relative to
the project and local fonts when line breaks matter.

Choose JSON for direct edits, TypeScript for data and curves, or JSX for
repeated structures. Read [recipes](references/recipes.md) for working motion,
clipping, sound and timing patterns. Only execute trusted code and media.
Run the project's type check when editing typed source.

## 3. Review, repair, then advance

Keep an evidence directory per pass. Here `$SKILL` means the installed
skill folder. Use the actual file paths and a fresh output directory.

```sh
node "$SKILL/scripts/sections.mjs" board.json next
vanta compile film.tsx -o work-in-progress.json
node "$SKILL/scripts/sections.mjs" board.json review work-in-progress.json --out out/intro-pass-1
```

Read the report and **open the generated images**. Use this order.

1. Read the opening, action and result without referring to the script. Check
   that the intended subject wins attention and the result answers the board.
2. Inspect the longest label and the actual footage underneath. Check a narrow
   display, the intended crop, subtitles, low contrast and collisions.
3. Examine consecutive frames at the incoming cut and at the fastest move.
   Watch the section at speed. Look for a missing frame, doubled endpoint,
   disappearing target, jump in scale or two objects demanding attention.
   Listen for displaced cues when sound is present.
4. Fix any defect in this section, regenerate its evidence and look again.
   After changing shared styles, assets or timing, recheck earlier affected
   sections. Use `vanta compare old.json new.json --strict -o changes.png`
   on equal timelines to find unintended pixel changes.
5. Record the frames examined, a concrete observation and any repair. Only
   accept a section you actually reviewed. If an issue remains, keep it
   active. Do not work ahead on another section or bulk-accept reports.

```sh
node "$SKILL/scripts/sections.mjs" board.json accept out/intro-pass-1/report.json --note "Frames 0, 32 and 59 show the selected train. The platform stays readable through the cut."
node "$SKILL/scripts/sections.mjs" board.json next
```

If the progress tool is unavailable, keep the same ordered review in a
written log. A new section must also pass its join with the previous one.
Use `vanta inspect` for bounds, `still` for a full frame and `strip` for nearby
frames. With read-only MCP use `check`, `inspect`, `still`, `sheet`, `strip`
and `diff` on compiled JSON within the root. Never treat tool output as
evidence that a human viewer understood the message.

## 4. Review the assembled film

After all sections pass, review every join again with the full soundtrack.
Check the opening at normal speed and the ending without looping. For loops
also review the last two frames followed by the first two. Run a delivery
check using [the full review helper](references/review.md).

```sh
vanta check film.tsx --strict
vanta render film.tsx -o out/film.mp4 --cache .vanta
node "$SKILL/scripts/review.mjs" film.tsx --out out/final-review --movie out/film.mp4
ffprobe -v error -show_streams -of json out/film.mp4
```

Review the contact sheet, every flag and the actual encoded video. The
helper samples a limited set of cuts. Supply `--beats` for others. Check
stream count, frame count, dimensions and duration against the board.
Listen to the mix. For a variant batch, dry-run the overrides first and
inspect each changed section, especially the longest replacement string.
Deliver the source, requested outputs and a short account of verification.
State any limitation or unreviewed evidence plainly.
