# Compare Vanta 0.1.0 with a working build

Use Node 22.18 or later, FFmpeg with libx264, ffprobe and Arial. Run both
builds on the same idle machine. The harness uses Node built-ins and launches
the two existing CLIs. It needs no install in `bench/`.

From the repository root, prepare the builds if needed and run the comparison.

```sh
npm ci
npm install --prefix out/public-install --no-save https://github.com/zgr2575/vanta/releases/download/v0.1.0/zgr2575-vanta-0.1.0.tgz
node bench/release.mjs --baseline out/public-install/node_modules/@zgr2575/vanta/dist/src/cli.js --candidate dist/src/cli.js --rounds 3
```

Rebuild with `npm run build` after editing the candidate. The paths and round
count above are the defaults. Explicit paths resolve from the current working
directory. For a smoke test use `node bench/release.mjs --rounds 1 --size 720p`.
The other size filters are `1080p` and `4k`.

Each run prints a new `bench/out/release-*/results.json` path. That directory
also holds the frozen JSON inputs, outputs and private caches for each build,
resolution and round. Compare the module hashes in `environment` to catch an
accidental comparison of identical builds.

## What the numbers mean

Both builds read the same two-second dashboard at 1280 × 720, 1920 × 1080
and 3840 × 2160. Three metric cards move while 32 bars animate on every
frame. Each MP4 uses 48 frames at 24 fps, silent H.264, CRF 18, the
`veryfast` preset and one drawing worker. Each build chooses its own default
segment concurrency.

The runner warms both CLIs once at the first selected resolution, then
alternates build order across rounds and sizes. Each sample measures elapsed
time from launching Node through CLI exit, including startup. Fixture setup
and verification run outside the timer. `samples` holds individual timings
and output sizes. `medians` gives milliseconds and the baseline divided by
the candidate, so a speedup above 1 means the candidate finished sooner.

| Case | Operation |
| --- | --- |
| startup | Launch the CLI with `--help` once per build per round |
| continuous | Render the whole animation without a cache |
| still | Export frame 24 as PNG |
| fresh | Fill an empty cache with two 24-frame chunks and assemble the MP4 |
| repeat | Request the identical export from that cache |
| changed | Edit a label visible from frame 24 and reuse only the first chunk |

The harness verifies cache counts, dimensions, codec, frame rate, decoded
frame count and continuous motion. It checks that a repeat matches the fresh
export and only the second chunk changes after editing. `quality` compares
corresponding outputs across builds using FFmpeg frame MD5s in decoded
YUV420P for video and RGBA for stills. Identical files share verification
work. If any frame differs, the runner counts differing RGBA pixels across
all frames and records the largest absolute channel difference (0–255).
It saves the report and exits nonzero on a pixel mismatch. Invalid exports
or unexpected cache behavior stop the run immediately.
