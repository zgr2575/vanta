# Match a soundtrack to a finished cut

`mixScore` mixes local audio files and copies the picture into a new MP4.
It replaces any existing audio. Keep the picture and its project clock
together so you can revise the mix without redrawing a frame.

```ts
import { beats, db, mixScore } from '@zgr2575/vanta/kit'

const clock = { fps: 30, duration: 360 }
const grid = beats(120, 6, clock.fps)
const reveal = grid.bar(2)
await mixScore(clock, './assets', './out/picture.mp4', './out/final.mp4', {
  music: {
    src: 'bed.wav', startFrom: 2, volume: db(-8),
    fadeIn: 8, fadeOut: 30, duck: [reveal], duckBy: 0.5,
    breaths: [grid.bar(4)], breathLen: 5,
  },
  cues: [
    { src: 'switch.wav', at: reveal, leadMs: 32, volume: db(-4) },
    { src: 'tap.m4a', at: grid.bar(4), maxS: 0.4, fadeOut: 3 },
  ],
  normalize: true,
})
```

Supply your own audio. Paths in the score resolve relative to the second
argument. Picture and destination paths resolve from the working directory.
FFmpeg and FFprobe must be on PATH. The output has stereo 48 kHz AAC at
192 kbps. A successful mix replaces the destination atomically. Use a
different path from all inputs.

## Plan the clock

`beats(bpm, offset = 0, fps = 30)` returns a grid with a downbeat at
`offset` frames. `at(n)` and `bar(n)` count from zero, with four beats per
bar. `snap(frame)` and `half(frame)` return the nearest beat and half beat.
The grid rounds absolute positions, which avoids accumulating a fractional
frame on each beat. `db(-6)` converts decibels to about 0.5 linear gain.

## Place cues

- `at` is the frame where the transient belongs. Set `leadMs` to the time
  before that transient in the source. If a cue would start before frame
  zero, the mixer trims the early samples and preserves alignment.
- `rate` defaults to 1 and accepts 0.25 through 4. Changing it affects both
  pitch and speed. Lead compensation follows the rate.
- `maxS` limits playback in seconds including the lead. Cue volume defaults
  to 0.6. Fade lengths use frames and default to zero.

## Shape the bed

`music` accepts a track or an array. Set `startFrom` in source seconds,
`enterAt` and exclusive `endAt` in project frames. Defaults are the source
start, frame zero and the end of the film. Bed volume defaults to 0.55.
Default fades span 1 frame in and 45 frames out. Set both to zero for a
hard cut. Files end naturally and any remaining timeline is silent.

`duck` lists hit frames in project time. Each dip starts two frames before
the hit and releases over fourteen frames. `duckBy` is the fraction of gain
removed at the hit, from 0 to 1, defaulting to 0.45. Overlaps take the
deepest dip. A `breaths` entry reduces the bed to 8% over three frames,
holds it there for `breathLen` frames (default 6), then restores it at the
listed frame. These envelopes are evaluated per sample.

## Delivery checks

Up to 64 combined inputs and 64 gain events per bed are supported.
`normalize: true` requests single-pass loudness normalization targeting
−16 LUFS and −1.5 dBTP. A latency-compensated limiter at 0.95 linear gain
is enabled by default. Set `limiter: false` to bypass it. Listen through
the final encode and measure it when delivery specifications matter.
Short clips and AAC compression can move the measured result.
