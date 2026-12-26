# Direct the viewer's attention

Decide what someone should be able to **point to**, **explain** or **do** after
one viewing. “Find the delayed train and its new platform” gives you a way to
judge the edit. “Make the board feel fast” leaves the important decisions open.

Name the viewer and the doubt they bring before choosing shots. A dispatcher
asks whether the update reaches the platform sign. A passenger asks where to
walk. The same product needs different evidence for each. Once that is settled,
use [craft](craft.md) to find a concept that belongs to this project and to
plan its camera, look, joins and payoff.

Treat the suggestions here as editing heuristics. Familiarity, language,
viewing distance and playback controls all change the difficulty of a shot.
An animation curve tells you how a layer moves. It cannot tell you where a
person looked or what they understood.

## Compose the answer first

Start with the frame that would let the viewer answer the question. On a
departures board, keep the train number, destination and new platform together.
Leave enough of the neighboring rows to show which information belongs to
which train. Then build the preceding state and decide what must change.

| Viewer needs to | Give priority to | Try removing |
| --- | --- | --- |
| Find a row | A clear left edge, familiar route name and one selection outline | Moving background, blinking clock |
| Follow a transfer | The object in transit and its destination | A simultaneous zoom into the source |
| Compare two values | Aligned digits, shared units and both readings in view | Rolling digits, a cut between readings |
| Learn a procedure | The control, the action and the affected area | A headline naming each action again |

Test the hierarchy at thumbnail size. Which shape stands out first? Enlarge
to the intended viewing size. Can you read the detail that shape led you to?
If a bright badge wins both tests but says nothing useful, reduce its contrast
or remove it. Preserve the contrast of essential text.

## Use location as a memory aid

- **Group by meaning.** Put the route and platform closer to each other than
  to the next departure. In Vanta, place related layers in a `group` so their
  spacing survives a move. Draw the selection behind the text in layer order.
- **Keep a landmark.** During a sort, follow the selected train by number.
  Move its entire row, then update the platform once the row settles. If the
  sort is incidental, omit it. A stationary row makes a small edit easy to spot.
- **Give a cut a destination.** End on the platform cell and begin the detail
  view with that number near the same screen position. Keep the train name
  visible through the cut. Check the adjacent frames for a surprising jump.
- **Signal a change of context.** When switching to another station, show its
  name before reusing the layout. Identical positions can suggest two records
  are the same even when they describe different trips.

## Stage anticipation, action and reading

Let the viewer locate the target before asking them to notice a small change.
For a 30 fps illustration of a platform reassignment, try the following cut.

| Frames, inclusive | Picture | Reason |
| --- | --- | --- |
| 0–44 | Train 214, platform 6, with the platform header in view | Establish what the number means |
| 45–56 | Extend an underline from the train number toward the platform | Lead the eye across the correct row |
| 57–74 | Keep the line and the old value still | Give the viewer a chance to anticipate the update |
| 75–149 | Replace the cell with “6 → 9” and label 9 “New platform” | Keep the previous value available for comparison |

The underline can be a `rect` starting at frame 45 with width
`tween(2, 320, 11, 'out')`. It reaches 320 at local frame 11 and stays there.
End the initial value at frame 75, exclusive. Start a new `text` layer there
with a distinct id. Reserve space for the wider replacement in the first layout.
For a recording of a real board, distinguish editorial annotations from its UI.

If the viewer misses the update, first try removing other movement around frame
75. If the original platform is hard to recall, keep both numbers visible longer.
If the underline seems to imply a clickable link, use a row highlight instead.

## Spend motion where it explains something

Use a continuous move for a path someone needs to follow, a cut for a jump in
time, and stillness when the work is reading. Try `inOut` for a row traveling
between stops and `linear` for a playhead representing elapsed time. Keep
measured values within their actual range. A spring can briefly suggest a
larger change than the data supports.

Split an unfamiliar process at decisions. Show one example all the way through,
then shorten repeated operations once their pattern is clear. Leave the result
of the previous decision visible if the next one depends on it. When a caption,
cursor and chart compete, replay with each hidden in turn. Keep the smallest
set that still explains the event.

## Make the edit readable and accessible

- Count reading time from the first unobstructed, legible frame. Play through
  at normal speed on the smallest intended screen. Allow time to find the
  subject, read the line and look back at the evidence. Shorten the sentence
  or extend the hold when any of those steps gets cut off.
- Use the delivery font and test the longest translation. Set `width` and
  `lineHeight` explicitly for captions. Break at a phrase boundary and keep a
  number with its unit. Check the brightest and darkest footage under the text.
- Pair color with words, position or a distinct shape. Watch muted with captions
  and describe essential visual changes in narration or a companion transcript.
- Avoid flashes, repeated pulses and abrupt full-frame travel. For a reduced
  motion version, hold the board fixed, replace the traveling line with a
  stationary outline and keep the labeled comparison. Preserve the reading time.
  For an autoplay placement, supply a useful still and plan pause controls in
  the player. An exported movie cannot respond to a device preference by itself.

## Check what the audience can conclude

Match the proof to the claim. Show speed with an honest start and stop, ease
with the complete set of steps, and reliability with a case that goes wrong
and recovers. A confident headline proves none of them.

Open with a real uncertainty and resolve it on screen. Keep time skips visible,
identify simulations and show exceptions that change what someone should do.
Avoid fake countdowns, invented activity or a guarantee inferred from one run.

Watch once without scrubbing. Ask a fresh viewer “Which train changed, and
where would you go?” A wrong train suggests checking the row grouping. A wrong
platform suggests checking the old and new labels. A correct answer after a
replay suggests trying a longer hold. These are hypotheses to test with a new
cut. A clean `vanta check` or a motion score cannot answer those questions.
