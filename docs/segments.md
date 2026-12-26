# Reuse frames and split a render

Pass a writable cache directory to keep finished video chunks between renders.

```sh
vanta render demo.json -o out.mp4 --cache .vanta
```

The CLI cache also keeps the finished movie in `exports/`. An exact repeat
hashes the scene, supplied assets, audio and export settings, verifies the
saved MP4 against its checksum and writes an independent copy to the requested
path. When `segments.reused` is true, FFmpeg did not run. The first cache fill
takes extra time and disk space. Omit `--cache` for a one-off job.
Use `renderCached` for this behavior in Node and `renderSegments` for chunks
only. Part and join operations always work directly with the chunks.

Run the same command after an edit. Vanta checks the cached chunks, renders any
that are missing or changed, then joins them in frame order. The CLI reports
`segments.hits`, `segments.rendered` and `segments.total` for the chunks assigned
to this run.

Chunks default to two seconds rounded to the nearest frame. Use `--chunk 60`
for exactly 60 frames per chunk. At 30 fps, a 135-frame project then splits into
frames 0–59, 60–119 and 120–134. Shorter chunks save more work on small edits
but start FFmpeg more often.

## Run chunks in parallel

```sh
vanta render demo.json -o out.mp4 --cache .vanta --chunk 60 --jobs 2
```

`--jobs N` sets an upper limit of 1 to 32 simultaneous chunk jobs. Use
`--jobs 1` for a serial render. The default allows up to four jobs through
720p and two through 1080p, with one job per four available CPU cores and
at least one job. Larger frames and renders with multiple drawing workers
default to one job. Each job runs its own FFmpeg encoder and can use up to
`--workers` drawing workers. Vanta may run fewer jobs than requested to
leave CPU time for encoding and limit the total to 32 drawing workers.
In Node, pass `jobs` to `renderCached` or `renderSegments`.

Changing the job limit preserves both cached chunks and finished movies.
Jobs can finish in any order. Vanta joins them in timeline order and mixes
audio once. If a job fails, Vanta stops scheduling new chunks, waits for
active jobs to finish and keeps completed chunks for the next attempt.

## Split the work across three machines

Give each machine the same project and assets. Use matching Vanta and FFmpeg
builds, fonts, chunk size, quality profile, CRF and preset. For a code
project, you can run `vanta compile demo.tsx -o demo.json` once beside the
source to freeze the scene. Keep the relative paths to the assets intact.

Run one command per machine. Each command writes only its share of the cache.

```sh
vanta render demo.json --cache .vanta --chunk 60 --part 1/3
vanta render demo.json --cache .vanta --chunk 60 --part 2/3
vanta render demo.json --cache .vanta --chunk 60 --part 3/3
```

Parts start at 1 and take turns. Part 1 gets chunks 1, 4, 7 and so on. A part
can be empty if there are more machines than chunks. Rerun a part to resume it.

Copy the finished MP4 files from all three cache directories into one
`.vanta` directory, preserving their names. On the machine with the complete
cache, project and source assets, run

```sh
vanta render demo.json -o out.mp4 --cache .vanta --chunk 60 --join
```

`--join` stops at the first missing or damaged chunk and reports its frame
range. Omit `--join` to fill gaps locally. File transfer is up to you and can
happen offline. Use trusted machines and caches. The checksum in each filename
detects incomplete copies but cannot verify who created a file.

## What changes a cache key

Each chunk depends on its frame range, canvas size, frame rate, background,
`--quality` profile, CRF, encoder preset and active layers in drawing order.
Changing the profile invalidates both cache levels even at the same CRF.
Group timing clips children recursively. A change to a layer's keyframes
invalidates every chunk where that layer is active.

Vanta hashes the bytes of referenced images, videos
and declared fonts on each run, so replacing a file in place counts as an edit.
The movie and chunk checks share each asset checksum within that run.
Keep inputs fixed during a render. System font files and tool versions are
outside the key. Use a fresh cache when those change. Exact movie reuse also
checks platform and architecture. Keep assets in ordinary local files and
reference all dependencies explicitly.

Chunks are silent H.264 MP4 files. FFmpeg copies the encoded video packets
and mixes audio once for the full timeline. You can change audio tracks,
video volume, `--mute` or `--workers` without rerendering the picture.
Encoding restarts at each chunk boundary, so file size and pixels can differ
slightly from a single uninterrupted encode.

Use a dedicated directory. Chunks from previous edits stay available until
you remove them. Once all renders and transfers finish, you can delete the
cache to reclaim disk space.
