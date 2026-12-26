# How we made Switch

[Watch the 44-second film with sound](https://github.com/zgr2575/vanta/releases/download/v0.5.0/Vanta-Switch.mp4)
· [4K master](https://github.com/zgr2575/vanta/releases/download/v0.5.0/Vanta-Switch-4K.mp4)

The designer has finished a motion poster for New York. Then a note arrives.
“Can we get this for all 12 cities?”

We needed the answer to be visible. A tour of renderer settings wouldn't
show the designer getting the job done, so we actually made the twelve
editions. FLORA is a fictional festival.

![Twelve FLORA motion posters from the same source](https://raw.githubusercontent.com/zgr2575/vanta/main/assets/switch-editions.jpg)

## Keep something editable

The petals are an original 3D animation rendered with OpenGL shaders.
Vanta composes that footage with live text, rules and a moving signal.
The city has its own layer ID. The display at 11.7 seconds is a designed
view of real source and inspection data.

![The city layer connected to the JSON field controlling it](https://raw.githubusercontent.com/zgr2575/vanta/main/assets/switch-edit.jpg)

At frame 66 of the template, `vanta inspect` gave a 445 × 128 pixel box
starting at (99, 629). We used those coordinates to place the selection
on the scaled preview. The [interface kit](kit/ui.md) keeps the handles
attached while the selection changes size.

At 19 seconds the command reads `vanta batch flora.json cities.json -o editions`.
Each row in the manifest selects a city name, artwork, color and coordinates.
The grid at 24 seconds plays the actual output files. The edit skips the
wait for the batch.

Try the same technique with the [small title project](../examples/title.json)
and its [two variants](../examples/variants.json). From a built checkout, run

```sh
node dist/src/cli.js inspect examples/title.json --at 1s
node dist/src/cli.js batch examples/title.json examples/variants.json -o out/editions
```

Edit a headline or a color in the manifest and render again. Use
[`--cache`](segments.md) when most of the timeline stays the same.

## What the clocks measure

The race at 26 seconds replays **a separate six-second logo test**. The
median elapsed times were 0.439 s with Vanta 0.1.0 and 3.957 s with Remotion
4.0.551. The unrounded figures give a speed ratio of 9.01 on that shot.
Read the [method and original trials](../bench/ident) before applying those
numbers to a different project.

## Borrow the process

We chose a filament as the recurring shape. It forms the petals, frames
the name and returns inside a switch. The score drops back when the switch
moves. With a different brief, start by finding the object or gesture that
belongs to that audience.

The finished film uses rendered 3D footage, original music and effects
made with OpenAI Sound, and Geist type. Native Vanta layers handle the
typography, reconstructed interface, timing and final composition. For
a lightweight way to experiment with lines and depth, try the new
[CPU-only curve example](../examples/filaments.ts).

An agent can follow the [launch workflow](../skills/vanta/references/launch.md)
and [review one section at a time](../skills/vanta/references/sections.md).
The [finishing helper](../skills/vanta/references/finish.md) rechecks earlier
frames against the assembled scene, mixes the score and extracts a poster
and contact sheet from the encoded MP4.
