# Give the film a point of view

[Direction](direction.md) decides what the viewer must understand. This page
decides how the film looks, moves and pays off. Read it before finishing the
board, then use the last section during each review. These are strong defaults.
A supplied brand, a real interface or an explicit request outranks them.

**Selling a product?** Complete [campaign](campaign.md) steps 1 to 4 first. It
supplies the evidence, promise, visual idea and board. This page makes that
idea striking. Clear but forgettable is a failed promo.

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
3. **The payoff.** Sketch the frame that answers the opening on the board.
   Build it only when its section becomes active.

Write them into the first section's `focus`, each section's `transition` and
the last section's `result`. Then try to break the plan.

- **Shuffle it.** If two sections can swap places without damage, nothing
  causes anything. Make one section use the result of the other.
- **Mute the words.** Hide every caption. If the change disappears too, you
  planned a talk with pictures.
- **Tell it with “so”.** “A slot opens, so the clinic calls Ines, so the day
  is full.” A story joined by “and also” is a feature list.

## Make the hook an image

Build one custom visual that exists only because of this idea. Open inside
the action or on a revealing contrast. A quiet image can carry the question.
Use the [opening review](hooks.md) before moving on.

- **Scale.** A tiny product detail fills the frame or carries something huge.
- **Contradiction.** Two things that shouldn't coexist share one composition.
- **Material.** Digital work behaves like paper, fabric, liquid or machinery
  because that behavior expresses the problem.
- **Point of view.** The viewer sits inside the queue, page, lens or package.
- **Interruption.** A familiar pattern breaks at one exact place.

Pick one and push it far enough to notice at thumbnail size. Test frames 0,
15 and 45 at 30 fps, or the same times at another rate. They should show a
subject, a development and a reason to keep watching. A drifting background,
word-by-word headline or logo reveal does not count.

**Plan the transformation into the product.** Match a silhouette, edge, color
or direction in the hook to a real part of the interface. A torn receipt edge
can become a table row. The product then resolves the image we started with.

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

**Push the composition.** At the hook and payoff, choose one bold decision and
commit. Let the subject fill most of the frame, crop it hard, leave a vast
empty field or set one word at architectural size. Name the foreground,
subject and background even in a flat shot. A centered heading above a
centered screenshot needs a specific reason to survive.

Vary the picture across the film. Lay all representative frames side by side.
They should share color, light and type while their scale, viewpoint and
density change. If they look like one template with new contents, recompose.

## Set type like part of the picture

- Use one family and two weights. Separate lead from support with a clear jump
  in size. Four nearly equal sizes give no hierarchy.
- Judge **size on screen**, which is `fontSize` times the camera scale. Shrink
  the frame to phone width and read it there.
- Let the picture speak first. A caption adds what the picture cannot show. It
  never announces a click that the viewer is watching.
- Keep one line of new reading at a time. Bring it in after the action settles
  or have it waiting before the action starts.
- Reveal reading copy as a unit. Expressive type may stretch, split, collide
  or build by letter when the motion acts out its meaning. Give it a still,
  readable pose and reserve it for a hook or payoff.
- Right-align changing numbers in a fixed width so the unit never shifts. Swap
  to the exact final value. Never show an invented intermediate as a reading.
- Break lines by sense. Avoid tiny labels above headings and a slogan
  wherever a result could be.

## Protect images and interfaces

- Never stretch a photograph, logo or screenshot. Set both dimensions and use
  `cover` or `contain`. Give the source at least layer size times the closest
  camera scale in pixels, or stop farther away.
- Use [editable interface states](interface.md) for the area that changes.
  A screenshot can carry the quiet surroundings if color, type and scale
  match at the boundary.
- Make a real capture feel directed. Crop to the area that matters, isolate its
  moving parts as aligned layers and quiet the rest. Keep one recognizable
  wide view so the viewer knows the close detail is the real product.
- Let interface parts leave the window when it helps the story. A result can
  lift out, grow into the scene and land in its destination. Keep its text,
  color and identity through the move.
- Avoid the default floating browser, tilted laptop and slow screenshot zoom.
  Use a device only when the device matters to the promise.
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

For a film with several sections, plan at least one signature handoff in which
the outgoing action creates the incoming scene. A cursor drag can pull open the
next space, a selected cell can expand into the full frame, or a falling shape
can land as a real control. Boundary frames must agree in position, size,
direction and color. Use ordinary cuts elsewhere so this one stands out.

Avoid a crossfade between unrelated layouts. Halfway through, neither can be
read. Wipes, spins and flashes draw attention to the edit. If a join needs an
effect to work, repair the two compositions first.

## Use spectacle where it does a job

3D, morphs, elaborate cursors and rich interface builds are welcome. None is
required. Name what the viewer gains before choosing one, then board the plain
version too. Keep the special version if it explains, persuades or creates a
more memorable expression of the promise. “It looks cool” needs that second
half. Choose one hero technique and let the others support it.

| Technique | Use it when | Leave it out when |
| --- | --- | --- |
| 3D product insert | Form, material, assembly, scale or a hidden side is the point | The product is a flat screen and the turn hides what it says |
| 3D space | Depth stands for real layers, stages or distance | It only tilts cards that must be read |
| Morph or matched transition | One thing truly becomes another | The two things are unrelated |
| Layered depth | Separating real interface parts reveals cause or importance | Every panel floats and none matters |
| Mask reveal | An edge in the scene uncovers a changed state | It is a decorative wipe |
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

**Build only what the renderer supports.** Groups can clip to a box, rounded
corners or a two-dimensional SVG path. Native meshes have no image textures.
For a screenshot turned in perspective or for motion blur, pre-render a
clip and composite it. Check edges,
sharpness and color at the largest frame.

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

**Climb toward the payoff.** Mark each section's visual energy from 1 to 5.
The payoff has the highest mark and the shot before it is lower. If the
marks are flat, change scale, density, speed or silence.

**Turn the payoff into an action.** For a promo, let its final shape make room
for the product name, one verb and a verified destination. The call to action
belongs to the same world. Avoid cutting to a stock end card.

## Compose the sound

- Choose a small palette from the subject. Paper, glass, switches, breath or
  tuned tones can give the product a recognizable voice.
- Align the audible attack to the contact frame. Trim silence from the start
  of a file before moving its cue.
- Layer a hero sound with a body, a crisp contact and a short tail. Keep small
  interface sounds much quieter.
- Create contrast. Thin the music or leave a short silence before the payoff,
  then let the result arrive. A sound on every move flattens them all.
- Keep speech clear, tails natural and peaks below clipping. Resolve with the
  final action instead of chopping the music at the last frame.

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
8. For a promo, which campaign job does this section perform? Cite the frame
   that proves it. If it only explains the sample topic, rebuild it.
9. Which frame would make this audience stop, want the result or believe it?
   If none would, strengthen the idea or composition before adding effects.

A section that passes checks but feels generic has not passed. Name the
default you fell into and replace it with something only this subject could
provide. Accept the section, then start the next one.
