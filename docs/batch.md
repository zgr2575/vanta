# Render a set of variants

Give each layer a stable ID and put the differences between videos in one JSON
file. Each row starts from the original project. Changing a nested layer only
requires its ID.

```json
[
  { "name": "morning", "overrides": { "headline": { "text": "Morning light" } } },
  { "name": "evening", "overrides": { "headline": { "text": "Evening light", "color": "#ffcc80" } } }
]
```

Run the included [variants](../examples/variants.json) against the
[title template](../examples/title.json). First review the planned changes,
then render the MP4 files.

```sh
vanta batch examples/title.json examples/variants.json -o out/versions --dry-run
vanta batch examples/title.json examples/variants.json -o out/versions --cache .vanta --workers 2
```

The example produces `daybreak.mp4` and `blue-hour.mp4`. Existing outputs
with those names are replaced. Keep inputs and outputs separate. Media paths,
including replacement `src` values, resolve relative to the template.

## What the report means

Each item in `variants` lists its output path and the layers whose fields
changed. The `before` and `after` windows use project frame numbers clipped
to every parent. A null window means a layer never runs. The end frame is
exclusive. If a title moves from frames 6–7 to frame 10, the affected
`intervals` are `[{"start":6,"end":8},{"start":10,"end":11}]`.

Vanta merges overlapping and adjacent windows. An edit to duration alone
includes only the added or removed frames. Other edits include the old and
new active windows. These intervals describe timeline coverage. A layer
can still be hidden, fully transparent or unchanged at a particular frame.

A dry run checks every variant without writing outputs or cache entries.
Checks include layer IDs and types, keyframes, colors, images, fonts,
media file presence and output collisions. FFmpeg decodes audio and video
during export. A runtime error stops the batch and leaves completed exports
in place.

## Keep repeated work small

Vanta renders one variant at a time. `--workers` controls drawing within
each render. Passing `--cache` shares [video chunks](segments.md) across
variants and subsequent runs. It also stores each finished movie, so an
unchanged variant is verified against its checksum and copied without
running FFmpeg. `segments.reused` is true for those outputs. The report
includes `segments.hits` and `segments.rendered` per output. Finished movies
take additional disk space in the cache. For best reuse, limit personalized layers
to the portion of the timeline where they appear. A full-length title
change affects every chunk.

Variants with the same effective changes produce the same movie. Vanta
renders it once and gives each name its own copy, even without `--cache`.
Preflight checks the template once, then only the layers each row overrides.

The list accepts 1–1,000 rows and up to 8 MiB of JSON. Names must be
unique ignoring case, start with an ASCII letter or digit, and contain at
most 100 letters, digits, underscores or hyphens. Windows device names
are reserved. An empty `overrides` object renders the original template.
Overrides replace entire fields, including keyframes. They cannot change
`id`, `type` or `children`. The keys `__proto__`, `constructor` and
`prototype` are reserved.
