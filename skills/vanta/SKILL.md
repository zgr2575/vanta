---
name: vanta
description: Research, art-direct, storyboard, animate, score and review original videos in Vanta. Use for SaaS explainers, product launches, release announcements, feature demos, ads, social teasers, brand films, data videos, captions, variants and repairs.
---

# Direct a video in Vanta

**Write the storyboard before scene code. Build one section at a time.
Review it with its incoming join, fix defects and record evidence before
starting the next section. Review the complete export after assembly.**

**Win the opening before building the rest.** For every new film, plan
[the hook](references/hooks.md) around a specific viewer, a visible stake
and the question the product will answer. Compare at least two opening
images on the storyboard. Include a top-level `hook` in the board. If the
opening could sell an unrelated product unchanged, replace it. A headline,
logo or expensive effect alone is insufficient.

Use `vanta` or `node dist/src/cli.js` from a built checkout. Run commands at the
project root. Set `$SKILL` to this skill's directory for the Node helpers.

**Use the native motion kit while directing.** Before settling on the look,
read [library](references/library.md), list the options and inspect the
signatures that fit the story. These are working components, available
directly from `@zgr2575/vanta/kit` without a browser.

```sh
node "$SKILL/scripts/library.mjs"
node "$SKILL/scripts/library.mjs" --show screenshotFocus
node "$SKILL/scripts/library.mjs" --category turns
```

Choose the mechanics after researching the product. Plan how the camera
finds a detail, how a control responds, which shape carries the viewer to
the next shot and how the result escapes the interface. A simple cut can
work better than a complex effect. Never force a cursor, mesh or transition
to satisfy a checklist. Put the saved time into the art and the story.

## A product name is enough to start

For a SaaS explainer, promo, launch, update, teaser or ad, own the complete
creative job. Match the assignment to [the viewer's decision](references/briefs.md).
Follow [campaign](references/campaign.md) and
[product research](references/research.md) **before boarding**. Do not wait for
the requester to supply a tagline, concept, UI screenshots, music or a script.
Read [formats](references/formats.md) for the specific kind of film requested.

1. Identify the official product and find current evidence. Gather real
   interface views and brand assets through authorized tools. When public
   capture is supported, run the helper with a real URL you found.

   ```sh
   node "$SKILL/scripts/product.mjs" "$OFFICIAL_URL" --out refs/product
   ```

   Inspect the actual PNGs. If a client-rendered page is empty or blocked,
   try a clean signed-out browser, official product tours, demo media or
   help-center screenshots. Save the sources and dates. Do not submit
   messages, expose private data or sign in on the user's behalf.
2. Choose a viewer and a moment when trying this product is worth it.
   Develop several visual ideas. Reject an interchangeable sales deck, a
   domain lesson masquerading as an ad, or a tutorial unless requested.
   Choose a compelling image and an unexpected transformation only this
   story earns. Give the product itself the starring role.
3. **Make the interface respond.** Collect real UI as visual evidence. Follow
   [the interface workflow](references/interface.md) for product shots. Use a
   capture for context when it stays sharp. Recreate the parts that change
   in code when the shot needs independent motion, legible close-ups or
   synchronized feedback. Verify both poses against the original and identify
   the reconstruction. Do not imply a scripted interaction was a live run.
4. Board the whole story and sound together. Include the
   [campaign evidence](references/campaign.md#4-board-the-film) on the board.
   Tie the strongest proof back to the opening. Never promise an outcome
   the evidence cannot show.
   Build in order as below.
   Design the opening, proof, payoff and close as a coherent film. Use the
   intended publishing format. Favor precise bold animation, custom art and
   a decisive finish. No effect, 3D shot or cursor is mandatory.
5. Deliver a finished mix unless silence is requested. Use available original
   audio tools or authorized assets. Choose music to match the board's arc,
   line up contacts and the payoff, and give speech space. A soundtrack
   supplied by the production host is part of this pass. Do not fetch
   commercial music. If audio is unavailable, disclose the silent export.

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

1. **Review the opening cold.** Play `opening.mp4` once muted, before reading
   your notes. Inspect `opening.png` at phone size. Identify the specific
   situation, the viewer's reason to care and what the next shot owes them.
   If those are unclear, fix and rerun this section. On the payoff section
   answer the earlier `revisitHook` note with a frame of visible proof.
2. Read the report. **Open every still and strip.** Try to answer the
   viewer's question from the images alone. Revisit the
   [critique](references/craft.md#critique-the-active-section). Check the smallest display, longest label,
   real footage, captions, contrast and collisions at full resolution.
3. Play at speed with sound where present. Include the previous ending in
   the range for each incoming cut. Inspect consecutive frames across that
   join, contact, fastest motion and first readable result. Check continuity,
   missing or duplicate frames, cue timing and competing movement.
4. Fix failures and repeat in a fresh directory. If the board, assets or
   accepted work changed, follow the [revision procedure](references/sections.md#evidence-and-revisions).
   Keep the section active while any required review is incomplete.
5. Record exact frames, what stayed legible or changed, join evidence and
   any repair and recheck. Accept only the latest pass you inspected.
   Never bulk-accept or work ahead. A clean check cannot establish comprehension.

```sh
node "$SKILL/scripts/sections.mjs" board.json accept out/intro-1/report.json --note "Train 214 remains legible at 0, 32 and 59." --hook-note "At 15 the platform changes with two minutes to departure. Can the passenger still catch 214?"
node "$SKILL/scripts/sections.mjs" board.json next
```

Use `--hook-note` only for the opening. Without the helper, keep the same
blocking sequence in a written log.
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

Follow the [full review](references/review.md). Replay the first few seconds
from the actual export and check the promised payoff against `revisitHook`.
Inspect the sheet and every
flag. Add `--beats` passes for missed cuts. Watch the entire encoded movie,
including every join and the ending, and listen to the mix. For loops add
`--loop` and inspect the last two frames followed by the first two. Verify
streams, dimensions, frame rate, count and duration against delivery specs.
Repeat affected reviews after fixes. Deliver the source, requested outputs,
evidence summary and any unresolved limitations.

For campaigns, apply the [ad test](references/campaign.md#6-run-the-ad-test)
to the encoded output. Record the exact frames that show product, action,
change, payoff and next step. If the example overshadows the product, go back
to the concept. Include the strongest frame as a poster and link the sources.
