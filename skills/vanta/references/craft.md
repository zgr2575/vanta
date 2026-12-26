# Give the film a point of view

[Direction](direction.md) decides what the viewer must understand. This page
decides how the film looks, moves and pays off. Read it before finishing the
board, then use the last section during each review. These are strong defaults.
A supplied brand, a real interface or an explicit request outranks them.

## Find the idea only this project could use

Look through the actual product, its files, users and vocabulary before
choosing a style. Put four answers on the board.

| Decide | Weak answer | Useful answer |
| --- | --- | --- |
| Who is watching, and what do they doubt? | Busy teams who want efficiency | A clinic receptionist who suspects rescheduling will lose someone |
| What does the product's own world look like? | Clean cards on a gradient | A day of appointment slots, where a gap is a visible hole |
| What proof would settle the doubt? | “Save time” with a rising chart | One freed slot, the patient who takes it and both records agreeing |
| What behavior becomes the film's motion? | Smooth, modern animation | Things move only along the day or between a person and a slot |

The concept is one sentence joining those answers. “The hole in the day
travels until someone fills it.” It should settle the layout, thread, joins
and ending. If it only settles the colors, keep looking.

**Fit the audience.** An operator wants the exact control and the exception.
A buyer wants the changed outcome and what it rests on. A newcomer needs one
ordinary example before any term. A developer trusts the real input and
output. Change the proof, pace and vocabulary for them, as well as the caption.

**Test for interchangeable work.** Swap in a competitor's name, logo and
accent on the board. If the film still works, rewrite it. Point to at least
three choices that would break, such as the opening object, the main action
and the final proof. Then compare it with your last film. A shared opening,
camera path or ending needs a reason from this project. Test again on the
first finished section by covering the logo and asking who it was made for.

## Commit to three things on the board

1. **The thread.** One object the viewer can follow from the first frame to
   the last. A calendar slot, a parcel, an invoice row. It changes state and
   keeps its identity.
2. **The path.** Where the camera stands at each stop and what sends it to the
   next one. If no event sends it, cut the stop.
3. **The payoff.** The frame that answers the opening. Compose it first and
   protect it. Everything earlier exists to make it land.

Write them into the first section's `focus`, each section's `transition` and
the last section's `result`. Then try to break the plan.

- **Shuffle it.** If two sections can swap places without damage, nothing
  causes anything. Make one section use the result of the other.
- **Mute the words.** Hide every caption. If the change disappears too, you
  planned a talk with pictures.
- **Tell it with “so”.** “A slot opens, so the clinic calls Ines, so the day
  is full.” A story joined by “and also” is a feature list.

## Build a place, then move through it

A slide deck replaces its contents. A film visits them. When the story moves
between related places, lay them out in one wide composition, give each a
fixed address and move one camera between them. When it happens in one spot,
hold the camera and let the subject act. When it jumps in time or place, cut.

```ts
import { animate, focusCamera, toScreen } from '@zgr2575/vanta'

const viewport = { width: 1280, height: 720 }
const camera = focusCamera({
  viewport, from: 'slot',
  regions: {
    slot: { x: 150, y: 210, width: 260, height: 130 },
    waiting: { x: 750, y: 190, width: 310, height: 210 },
  },
  moves: [
    { at: 90, frames: 38, to: 'waiting' },
    { at: 210, frames: 34, to: 'slot' },
    { at: 420, frames: 46, to: 'stage' },
  ],
})
// A far plane travels a quarter as far. Paint it first and extend it past both
// frame edges so travel never exposes its end.
const far = { x: animate(600, f => (toScreen(camera, { x: 640, y: 360 }, f).x - 640) * 0.25) }
```

**Direct the camera like an operator.**

- **Something asks for the move.** A cursor departs, a row lifts, a message
  leaves. Start that first, then let the camera catch up a few frames later.
  See [Lead the camera with the cursor](recipes.md#lead-the-camera-with-the-cursor).
- **Land before the evidence.** Finish the move, then click, change or reveal.
  A small change during a large move is easily missed.
- **Keep a landmark.** Something visible before the move stays visible for
  most of it. When neither end shares anything, go wide first or cut.
- **Respect geography.** If the list lives to the right, going back means left.
- **Change distance on purpose.** Close for a decision, medium for an action,
  wide for a consequence. Three stops at one distance feel like slides.
- **Hold with confidence.** A still frame is right while someone reads. Don't
  add drift to hide a hold that has nothing in it. Shorten the hold.

Vanta has no motion blur. A very fast pan becomes a row of separate pictures.
Look at the strip. If the subject jumps by more than its own width between
frames, slow the move, shorten the distance or cut.

**Keep section reviews honest under one camera.** Plan every region on the
board. Start each section at the camera's departure, so the move belongs to
the arriving section as its incoming join. Add only that move and that
section's content. The camera holds after its last move, so accepted frames
stay put. If new content is visible in an earlier wide shot, review that
section again.

The section check is strict and rejects a sampled layer that is fully out of
view or text crossing the frame edge. Keep `stage` at the viewport size, as
above. Limit each place's `start` and `duration` to the frames when some of it
is visible, and frame stops so no line of text is cut. If a place can't meet
that, use a carried object or a plain cut. Don't accept a failed report.

## Choose a look you can defend

Take the palette and shapes from the subject. A clinic calendar suggests paper,
ink and one appointment color. Write a single sentence that rules things out,
such as “daylight, matte surfaces, one coral slot”.

- **One accent with one meaning.** If coral means the open slot, no button,
  heading or chart gets coral. The viewer learns the code without a legend.
- **Contrast is a budget.** Spend the strongest contrast on the focal point.
  Quiet the neighbors before enlarging the subject.
- **One light.** Every shadow falls the same way. Use a tight faint contact
  shadow plus a wide soft one on two stacked rects. Higher objects get softer,
  farther shadows.
- **One family of corners.** An inner radius is the outer radius minus the
  padding. Matching both makes the inside look swollen.
- **Asymmetry with a reason.** Leave space where the subject will move.

Be suspicious of a purple gradient, glass panels, glowing orbs, floating chips
and three matching cards. They fit any product, so they say nothing about this
one. Detail inside the subject beats decoration around it.

## Set type like part of the picture

- Use one family and two weights. Separate lead from support with a clear jump
  in size. Four nearly equal sizes give no hierarchy.
- Judge **size on screen**, which is `fontSize` times the camera scale. Shrink
  the frame to phone width and read it there.
- Let the picture speak first. A caption adds what the picture cannot show. It
  never announces a click that the viewer is watching.
- Keep one line of new reading at a time. Bring it in after the action settles
  or have it waiting before the action starts.
- Reveal a line as a unit. Animate words separately only when their order
  carries meaning. Skip per-letter effects.
- Right-align changing numbers in a fixed width so the unit never shifts. Swap
  to the exact final value. Never show an invented intermediate as a reading.
- Break lines by sense. Avoid tiny labels above headings and a slogan
  wherever a result could be.

## Protect images and interfaces

- Never stretch a photograph, logo or screenshot. Set both dimensions and use
  `cover` or `contain`. Give the source at least layer size times the closest
  camera scale in pixels, or stop farther away.
- Rebuild the area that changes from real layers. A screenshot can carry the
  quiet surroundings if color, type and scale match at the boundary.
- Use plausible, varied and consistent data. A total must equal its rows. A
  count must drop when an item leaves. Label invented data when it could be
  mistaken for evidence.
- Show the full cause. The pointer arrives, the control gives, the state flips
  and the consequence appears where the viewer is looking.
- **The world remembers.** After an approval, “4 waiting” becomes “3 waiting”.
  One stale value makes the whole demonstration feel staged.
- Keep real marks unmodified. Never invent customers, quotes or results.

## Composite and time as one event

Group things that share a fate. A group fades as one picture, so overlapping
children don't show through each other. A group shadow follows the combined
silhouette. Colors can't be keyframed, so stack two states and fade the upper
one. Clips are rectangular, so avoid a masked edge crossing a rounded corner.

Make one action lead and let its consequences follow in order of cause.

| Order | Part | Feel |
| --- | --- | --- |
| 1 | Pointer or hand arrives | `travel`, fully settled |
| 2 | Control responds | Immediate, small and brief |
| 3 | Main state changes | `enter`, the clearest move in the shot |
| 4 | Supporting values update | Slightly later, quieter |
| 5 | Everything rests | Long enough to find, read and compare |

Starting all five together looks mechanical and even spacing looks like a
metronome. Overlap related parts. Leave air before the one that matters.
Large objects take longer than small ones over the same distance. Leaving is
usually quicker than arriving. Data never overshoots.

## Make every join carry something

Pick the simplest join that keeps the viewer oriented.

| Join | Use it when | Check |
| --- | --- | --- |
| Camera travel | Both places share the stage | The landmark survives most of the move |
| Carried object | The same thing enters a new context | Position and size agree across the boundary |
| Matched shape | Two things are meaningfully alike | The likeness makes a point |
| Cut on action | One gesture continues at a new distance | Direction and speed continue |
| Plain cut | Time, place or argument changes | The new subject is instantly clear |

Measure a carried join with `vanta inspect` on the last and first frames. The
object's box should agree unless the jump is the point. For a moving object,
compare the step before the boundary with the step after it. A sudden change
of speed reads as a hitch even when the positions match.

Avoid a crossfade between unrelated layouts. Halfway through, neither can be
read. Wipes, spins and flashes draw attention to the edit. If a join needs an
effect to work, repair the two compositions first.

## Use spectacle where it does a job

3D, morphs, elaborate cursors and rich interface builds are welcome. None is
required. Name what the viewer gains before choosing one, then board the plain
version too. Keep the special version only if it explains or persuades better.

| Technique | Use it when | Leave it out when |
| --- | --- | --- |
| 3D product insert | Form, material, assembly, scale or a hidden side is the point | The product is a flat screen and the turn hides what it says |
| 3D space | Depth stands for real layers, stages or distance | It only tilts cards that must be read |
| Morph or matched transition | One thing truly becomes another | The two things are unrelated |
| Cursor choreography | A person's choice or the exact control matters | The system acts alone, or it is a touch product |
| Interface build | Assembly order explains the structure | The viewer needs the finished screen to follow the task |

**Make a 3D insert belong.** Give it one job and one clear camera move. Match
the film's light direction, contrast, lens feel and background color. Enter
from a matching silhouette or a detail already on screen, let the subject turn
to its informative side, then rest there. Return to the same object in the
flat world. Labels and controls that must be read stay in crisp 2D layers
outside the 3D move. If the insert is the most memorable shot but the viewer
can't say what it showed, it is a distraction.

Use a clip rendered in a 3D tool. Match the project frame rate, render at the
largest size it will appear and include the matching background. Import it as
a `video` layer and pull a still early to confirm that it decodes and that its
edges and color meet the canvas cleanly. Use native 3D only if the installed
version documents it. Without a good model or clip, a strong flat shot wins.
See [Build in depth](recipes.md#build-in-depth).

**Give the cursor intent.** Enter late, travel once with `travel`, slow into
the target and rest before pressing. Move it away or leave it still while the
result is read. Skip wandering, circling and hovering over unused controls.

## Shape energy and earn the ending

- **Open inside a situation.** Frame 0 shows a specific subject with something
  unresolved. An empty slot raises a question. A logo doesn't.
- **Teach once, then accelerate.** Show the first example in full. Compress
  repeats because the viewer can now predict them.
- **Vary the density.** Follow a busy passage with one large quiet fact. If
  all sections have the same length, layout and move, the rhythm is a deck.
- **Let anticipation work.** Show the target, pause briefly, then change it.
  Expectation gives a small move weight. Too long and it becomes waiting.
- **Pay off with a consequence.** Return to the opening composition with its
  problem solved. Keep the evidence and remove the competition.
- **Stop.** Hold the answer for a comfortable read and end. A brand can grow
  from the final object. It should not replace the proof.

Put sound cues on contact and leave space around the payoff. A sound on every
move flattens them all.

## Critique the active section

Open the evidence and answer in writing. Repair the first failure before
polishing anything else, then render the same frames again.

1. Which object wins at thumbnail size, and is it the right one?
2. What caused this move, and did the camera land before the evidence?
3. Does the incoming join keep the subject, direction and scale?
4. What is stale, cropped, blurry, misaligned or impossible in the interface?
5. Does every element help? Remove any that could go without loss.
6. Does this section differ from the last in distance, density or duration?
7. What does the viewer now know that the next section will use?

A section that passes checks but feels generic has not passed. Name the
default you fell into and replace it with something only this subject could
provide. Accept the section, then start the next one.
