# Five worked beat maps

Each example uses 30 fps and **inclusive** frame ranges. For a top-level layer
covering frames 60–89, set `start` to 60 and `duration` to 30. Its first
keyframe is local frame 0. When changing frame rate, convert the boundaries
in seconds, round each boundary once and subtract adjacent starts for durations.
Adjust these timings after watching the cut at delivery size. Borrow how each
map reasons. Reusing its objects or shot order gives a new subject someone
else's film.

## Connected product demo · 18 seconds · 1280 × 720

Show an editor using Vanta to fix a caption that covers a station sign.
The **before** and **after** must show the same source frame. Keep the station
name, crop and time reference visible so the viewer can verify the fix.

| Film frames | What the viewer sees | What connects the shots |
| --- | --- | --- |
| 0–74 | A train arrives. The caption hides the platform number. Freeze on frame 45 of the example project. | Keep the sign in the right half of the shot. |
| 75–164 | Show the still beside the relevant output of `vanta inspect trip.ts --at 45`. Highlight the caption id and its vertical position. | Match the label beside the still to the id in the output. |
| 165–254 | Cut to the same layer in the source. The editor moves its caption band from y = 520 to y = 80. | Keep the preview still visible and identify this as an edit by the author. |
| 255–344 | Replace the preview with a newly rendered still from project frame 45. Hold on the uncovered number. | Use the identical preview bounds. Only the caption band should change. |
| 345–449 | Replay the affected passage at full size. Check that the new position stays clear as the train moves. | Start slightly before the original obstruction. |
| 450–539 | Show both crops labeled “Before” and “After” with the platform number readable in the second. | End on the evidence of the fix. |

The film clock and the project being demonstrated are separate. Run
`vanta still trip.ts --at 45 -o before.png` and repeat with `-o after.png`
after editing. Use actual inspection output. Bounds help locate a layer, while a person must judge
whether it hides a significant part of the footage. If the scene is shorter,
cut the editor navigation before cutting the replay.

## Vertical explainer · 12 seconds · 1080 × 1920

Teach the difference between `start` and `trim`. Use a 30 fps clip of a diver
with a clearly different pose two seconds in. Pick footage where both poses
are easy to distinguish even at phone size.

| Frames | Picture | Caption |
| --- | --- | --- |
| 0–74 | Stack a source strip over a project timeline. Both markers sit at zero. Show the diver waiting. | “Where does the clip begin?” |
| 75–164 | Slide the clip block to project frame 30. Leave its first thumbnail unchanged. | “Start at frame 30. The clip appears one second later.” |
| 165–254 | Keep the block at 30. Advance the source marker to 2 s and replace the first thumbnail with the dive. | “Trim two seconds. Now it opens mid-dive.” |
| 255–359 | Replay from project zero. The playhead reaches 30 at film frame 285 and the dive begins. Leave the entry points marked. | “The dive starts at project time 1 s, source time 2 s.” |

The first diagram uses zero for both settings. The final video layer uses
`start` of 30 frames and `trim` of 2 seconds inside a group starting at 255.
Keep the diagram outside that video layer so it remains visible during the wait.
Place captions in their own space below the diagram. Check a screenshot with
the destination player's buttons and subtitles visible. Reflow any covered
line and leave the time markers in fixed positions during the explanation.

## Benchmark · 16 seconds · 1920 × 1080

Compare the wait from CLI launch to finished MP4. This example uses the
recorded medians in the Vanta repository's `bench/samples.json` and the setup
in `bench/README.md`. They describe one historical run. Recompute the values
from the appropriate samples if the versions, machine or workload change.

| Frames | Picture | Evidence to keep visible |
| --- | --- | --- |
| 0–89 | Show the moving title and the captioned video as adjacent thumbnails. | Each output is 120 frames, 1280 × 720, 30 fps, H.264. |
| 90–209 | Under “Moving title” show three horizontal bars. | Vanta 328 ms, Remotion 3,452 ms, HyperFrames 5,771 ms. |
| 210–329 | Add “Caption on video” beside the first chart. Keep row order and scale identical. | Vanta 1,045 ms, Remotion 4,392 ms, HyperFrames 6,498 ms. |
| 330–479 | Hold both plots. Read across each matched pair of bars. | “All three engines took longer on the video task.” |

Use matching zero-based axes ending at 7,000 ms. For a 630 px plotting width,
set each bar width to `630 * ms / 7000`. Put exact values beside the bars.
Reveal completed rows together so intermediate lengths cannot pass for samples.
Label both panels “Median of 3 trials · lower is faster” and include versions
Vanta 0.1.0, Remotion 4.0.551 and HyperFrames 0.10.73.

Reserve a readable methods line for Windows 11, i9-14900K and fresh processes
after warm-up. Include the full setup with the video. Startup is part of this
measurement. Neither a general speed ranking for long projects nor the cost of
decoding alone follows from comparing these two different scenes.

## Before and after loop · 6 seconds · 1280 × 720

Compare two grades of a single photograph. Align the images exactly. Put the
unmodified **Before** on the left and the graded **After** on the right. Keep
both labels near the outer edges, within the 240 px that always show each side.
Choose a recognizable detail near the center that changes under the grade.

| Frames | Position of the vertical divider | What becomes visible |
| --- | --- | --- |
| 0–44 | From x = 640 toward 1040 | The original expands across the detail. |
| 45–89 | From 1040 back toward 640 | The graded image returns from the right. |
| 90–134 | From 640 toward 240 | The grade passes across the same detail. |
| 135–179 | From 240 back toward 640 | The original advances into the next cycle. |

Draw After full size first. Put Before in a left-aligned group with `clip`
enabled. Set its width and the divider's x to the same scalar,
`animate(180, f => 640 + 400 * Math.sin(f * Math.PI / 90))`. Explicitly size
the child image to 1280 × 720 so changing the clip width never rescales it.
Draw the labels last, outside the group.

Check frames 178, 179, 0 and 1 in playback order. The divider should travel
right by about 14 px per frame through the seam. Frame 180 would repeat frame
0, so stop at 179. Run `vanta motion loop.mp4 --loop` and watch several cycles.
For a static alternative, use the evenly split view from frame 0.

## One continuous product story · 20 seconds · 1280 × 720

An invented clinic scheduler, made for a receptionist who doubts that filling
a cancellation is safe. **The hole in the day travels until someone fills it.**
The calendar, waiting list and patient's phone share one 1280 × 720 stage.
The thread is the 10:40 slot. Coral marks the opening and nothing else.

| Section, frames | Picture and camera | What it hands on |
| --- | --- | --- |
| Gap, 0–89 | Close on a full morning with 10:40 empty. “3 waiting” is visible at the right edge. Hold still. | An unanswered gap |
| Match, 90–209 | The cursor leaves for the list and the camera follows. It lands, then the one patient free before noon stands out from two who are not. | A reason to choose Ines |
| Fill, 210–299 | Ines's row lifts and travels back. The camera follows it to the slot. The coral disappears as her name lands. The list drops to 2. | A filled slot |
| Confirm, 300–419 | A message leaves the slot for her phone. Travel with it, land, then read “Today at 10:40”. Her reply appears. | Agreement on both sides |
| Whole, 420–599 | Pull back to the full stage. Calendar, list and phone agree. Rest for the last four seconds. | The opening gap, closed |

Each camera move opens its section, so it is built and reviewed as that
section's incoming join. Fill can be brief because the viewer already
knows both places. The proof is agreement between three records, so
all three must be readable in the final wide. If they aren't, bring them closer
together and enlarge them on the stage.

This film has no use for 3D or a transition effect. A maker of the exam chair
might open on a rendered turn that shows how it folds. A buyer comparing
clinics would need the filled slots across a real month. Change the audience
or the claim and the board should change with it.
