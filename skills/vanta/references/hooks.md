# Earn the next few seconds

Before coding, pick the one person whose attention this film needs to earn.
Name something they recognize at a glance and a consequence they want to
avoid or achieve. Let the image do enough work that the narration can add
meaning instead of identifying the object.

## Try two genuinely different openings

Sketch both options on the storyboard. Changing the font, easing or
background of the same shot counts as one option.

| Start from | Opening picture | What keeps this viewer watching |
| --- | --- | --- |
| A costly mismatch | The number in a review and its source disagree, highlighted side by side | A reviewer needs to know which one to trust before signing off. |
| A surprising result | A finished invitation folds into the three hurried notes it came from | An organizer wants to see how the picture became something ready to send. |
| A deadline | A platform change lands beside the departure time as the boarding window shrinks | A passenger has to decide whether to move now. |
| A quiet contradiction | An empty appointment at 10:40 sits beside three waiting patients | A receptionist can see a chance to fill the gap. The stillness helps. |

Make the opening specific to the product's real proof. If it could introduce
three unrelated apps, replace the setup. Do not fabricate urgency, a failure,
an endorsement or an impressive number. Use illustrative data explicitly.
A logo, a question in big type or an energetic transition can support the
image. None answers who should care on its own.

Choose the concept that makes the next action feel necessary. Write its
visible subject, stakes, open question and payoff into the board. Carry one
identifiable element into the product action. A selected number can become
the search term, then remain highlighted in the source.

## Put the hook on the board

Place this object at the top level beside `sections`. Use a real section id
for `payoff`. A campaign can inherit `audience` from its campaign block.

```json
{
  "hook": {
    "audience": "Reviewer checking a manuscript before submission",
    "firstFrame": "The claim is selected. The citation beside it is unresolved.",
    "stakes": "A weak citation can send the paper back for revision.",
    "question": "Does the paper actually support that sentence?",
    "payoff": "evidence"
  }
}
```

For a noncommercial story, use the viewer's curiosity as the stakes. For a
loop, the payoff can be the same section as the opening. Preserve an
explicitly requested opening and adapt this review to the brief.

## First pass without sound

The [section helper](sections.md) generates `opening.mp4` and `opening.png`
for a board with a hook or campaign. The silent draft ends at three seconds
or the end of section one, whichever comes first. Its contact sheet samples
frame zero, about half a second, about one and a half seconds and the last
frame, in reading order. Short openings use only distinct in-range samples.
The report lists the precise frame numbers.

1. Watch the silent preview once, without rereading the plan. What did you
   notice first? Describe the next event you expect.
2. At thumbnail size, identify the job or consequence in the image. Cover
   the headline and brand mentally. Keep relevant product labels visible.
   Can you still tell what is happening? In a typography-led brief, test
   whether the words themselves make a concrete promise.
3. Check the full-size stills for clipped words and the strip for a transient
   blank. Check that the first deliberate pose is present from frame zero.
   If the setup is too slow, try cutting everything before the first
   meaningful image. If it is too fast, drop a competing element.
4. Rewatch with sound. Does the first line deepen the image? Does music leave
   space for the question? Keep the facts and promise intelligible on mute.
5. Revise before accepting. Record a separate `--hook-note` with a frame,
   visible evidence, the viewer's reason to care and the question to repay.
   Do not claim playback if the environment only provided stills.

When `next` returns `revisitHook`, compare that note with the payoff frame.
The same object or decision should have changed in a way the product caused.
Confirm the answer survives the final edit and delivery crop. If the opening
promised more than the product can demonstrate, narrow the opening.

The helper checks files and review order. It cannot measure attention,
persuasion or recall. If possible, show the muted opening to a fresh viewer
and ask what they think is about to happen before giving them any context.
