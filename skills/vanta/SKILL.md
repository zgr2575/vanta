---
name: vanta
description: Storyboard, build, review and render video in Vanta using JSON, TypeScript or JSX. Use for original motion graphics, SaaS explainers, product demos, captions, data videos, video variants and repairs to Vanta timelines.
---

# Direct a video in Vanta

**Write the storyboard before scene code. Build one section at a time.
Review it with its incoming join, fix defects and record evidence before
starting the next section. Review the complete export after assembly.**

Use `vanta` or `node dist/src/cli.js` from a built checkout. Run commands at the
project root. Set `$SKILL` to this skill's directory for the Node helpers.

## 1. Find the idea and board the film

Read the brief, source, assets and delivery constraints. Use
[direction](references/direction.md) to identify the viewer's decision.
Read [craft](references/craft.md) before locking the board. Consult
[worked boards](references/formats.md) for a relevant format.

- Name a specific viewer, what they already know, the question they bring
  and what would settle it. For a dispatch lead, a reassigned stop reaching
  the right driver's manifest may be the proof. For the driver, open on
  the changed route and end on the next turn.
- Derive the concept from a distinctive project detail. For an open brief,
  sketch two different ways to reveal it and choose the stronger one.
  **Swap the product name and audience.** If the same film still works,
  replace the generic beat with a real constraint, gesture or consequence.
  Keep explicit user choices. Label assumptions and illustrative data.
  Verify capabilities, numbers, marks and claims against supplied or
  authorized sources. Leave the viewer free to judge the evidence.
- Write three lines for the whole film. What carries through it? Where does
  the camera travel or stay fixed? Which frame delivers the payoff, and
  what can we see there? Set type, palette, light, timing and sound intent.
  Consider a dimensional transition, a precise cursor or a UI assembling
  in depth when it makes the idea clearer. Each is optional.

Board the whole piece in the user's format or use the
[JSON storyboard and progress tool](references/sections.md). For repairs,
board the affected span and both joins. A loop can be one section with a seam.
Use one frame clock for picture, captions and audio. Fit the requested duration.

Give every section a stable id, inclusive start and exclusive end. Sketch its
opening, focal point, action, visible response, reading hold and handoff.
Mark the critical project frame as `representativeFrame`. Check the plan for
missing causes, unsupported outcomes and time to read. Proceed unless the
user requested signoff or an essential decision is missing.

## 2. Build only the active section

Start with the frame that proves the point. Check hierarchy at thumbnail
size and legibility at delivery size. Animate into and out of that frame.
Use [recipes](references/recipes.md) for camera, timing, depth and revisions.

Keep the full canvas duration from the start. Give each section a timed
group with its own local clock. For a continuous camera, map regions in
advance and append only the current moves and timed children. Keep accepted
frames unchanged. Use unique layer ids, project-relative assets and local
fonts. Paint in array order. Positions are top left in pixels.

Prefer the existing project language. JSON suits direct edits, TypeScript
suits data and curves, JSX suits repeated structures. Execute only trusted
code and media. Type-check typed source. Freeze a fresh JSON beside the
source after every edit. For JSON, review the original directly.

## 3. Block advancement until review passes

Run `next` before starting a section. Use fresh evidence paths for each pass.
This example covers a first section ending at frame 60.

```sh
node "$SKILL/scripts/sections.mjs" board.json next
vanta compile film.tsx -o work.json
node "$SKILL/scripts/sections.mjs" board.json review work.json --out out/intro-1
vanta render work.json --draft --from 0 --to 60 -o out/intro-1/play.mp4
```

1. Read the report. **Open every still and strip.** Try to answer the
   viewer's question from the images alone. Revisit the
   [critique](references/craft.md#critique-the-active-section). Check the smallest display, longest label,
   real footage, captions, contrast and collisions at full resolution.
2. Play at speed with sound where present. Include the previous ending in
   the range for each incoming cut. Inspect consecutive frames across that
   join, contact, fastest motion and first readable result. Check continuity,
   missing or duplicate frames, cue timing and competing movement.
3. Fix failures and repeat in a fresh directory. If the board, assets or
   accepted work changed, follow the [revision procedure](references/sections.md#evidence-and-revisions).
   Keep the section active while any required review is incomplete.
4. Record exact frames, what stayed legible or changed, join evidence and
   any repair and recheck. Accept only the latest pass you inspected.
   Never bulk-accept or work ahead. A clean check cannot establish comprehension.

```sh
node "$SKILL/scripts/sections.mjs" board.json accept out/intro-1/report.json --note "Opening, no incoming cut. Frames 0, 32 and 59 keep train 214 legible. Playback confirms the underline lands on platform 6."
node "$SKILL/scripts/sections.mjs" board.json next
```

Without the helper, keep the same blocking sequence in a written log.
For a later join, record a finding such as "Frames 57-63 keep train 214
at the same height. The old platform remains beside the new one at 63."
Use `check`, `inspect`, `still`, `sheet` and `strip` via CLI or read-only MCP.
Record missing evidence honestly.

## 4. Review the assembled film

```sh
vanta check film.tsx --strict
vanta render film.tsx -o out/film.mp4 --cache .vanta
node "$SKILL/scripts/review.mjs" film.tsx --out out/final-review --movie out/film.mp4
ffprobe -v error -show_streams -of json out/film.mp4
```

Follow the [full review](references/review.md). Inspect the sheet and every
flag. Add `--beats` passes for missed cuts. Watch the entire encoded movie,
including every join and the ending, and listen to the mix. For loops add
`--loop` and inspect the last two frames followed by the first two. Verify
streams, dimensions, frame rate, count and duration against delivery specs.
Repeat affected reviews after fixes. Deliver the source, requested outputs,
evidence summary and any unresolved limitations.
