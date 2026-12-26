# Direct an interface change

Start from two verified states. Write down what the viewer needs to see
change between them. Preserve the product's labels, hierarchy and data.
Treat a screenshot as a reference first. Decide which parts will actually
appear as pixels in the film.

| Shot | Useful approach |
| --- | --- |
| Show where the feature lives | A wide, authentic capture, short enough to orient the viewer |
| Follow one interaction or push into small text | Rebuild the active controls, labels and response as native layers |
| Animate one area of a complex page | Keep the quiet part as a capture and replace the active region completely |
| Prove that something ran | Use actual authorized footage or verified output with its provenance |

## Before code

1. Review the reference at delivery size and at the tightest planned crop.
   Calculate how much of the source the viewer will see. A 450 px region
   filling a 1600 px shot will not gain detail from a 4K export.
2. Choose the part that anchors the eye across the change. Identify the
   control, the response and the proof. Board the rest pose, the contact
   frame, the first visible reaction and the reading hold. State which
   geometry may be simplified for legibility.
3. For a native proof shot, put the real reference alongside the board.
   In the campaign block use `reconstruction` in place of `capture`, and add
   `"rebuild": {"reference":"refs/after.png","layers":["source-row","verdict"]}`.
   List only editable leaves (`text`, `rect`, `ellipse`, `path` or `mesh`)
   that show the actual result at the representative frame. Group IDs,
   screenshots and video layers do not satisfy `rebuild.layers`. For
   a CLI demonstration, the saved command output can be the reference
   for fields you draw as text.
4. For a hybrid shot, choose the evidence that proves the promise.
   If the proof is inside an image or video, use `campaign.capture` for
   that file and check the editable overlays visually. If the proof is
   a rebuilt control, use `rebuild` for its reference and named leaves.
   The supporting footage may stay in the composition. A decorative
   border alone cannot establish a claim. Keep illustrative values
   clearly distinct from a documented result.

## Build only the active section

- Work in one coordinate system. Give each moving part a persistent id.
  Use `uiLayout` from `@zgr2575/vanta/kit` to define named rectangles and
  changes to them. Spread `layout.boxes.row` on a layer or clipped group.
  `layout.pin('row',{u:1,v:0.5,dx:-20,dy:-8})` tracks its right edge with
  fixed padding. `layout.at('row', frame)` returns a numeric rectangle for
  the pointer or camera. The positions are local, before parent transforms.
- Put text, icons, highlights and borders in separate layers. Reflow the
  neighboring rows when a detail opens. Clip scrolling text to the pane.
  Avoid scaling letters nonuniformly as the box changes size.
- Make each action cause a response. A pointer can land on the real hit
  target, a tab can move its underline, and the chosen passage can appear
  beside the line that requested it. Keep that line visible long enough to
  compare. Leave the pointer out if a selection or direct cut reads better.
- Match the state before and after a cut by preserving one coordinate and
  a recognizable feature. If the source is a screen recording, crop out
  baked-in cursors before adding a second one. Never overlay live text on
  a duplicate image of itself.

## Check the result

Use `inspect` on the contact frame. Confirm the pointer tip, target and
selection agree after transforms. Inspect a strip across the opening and
closing edges of a mask. At the payoff frame compare the actual reference
with your render. Look at spelling, state, number of rows, selected item,
evidence text, reading order, scale and whether one layer covers another.
Check the image at phone size and at delivery resolution. Retain a camera
move only if it helps a viewer find the changed part.

The evidence check can confirm file identity and visible layer bounds.
It cannot check factual equivalence or detect every occlusion. Say which
parts were redrawn and whether the underlying result is real or illustrative.
