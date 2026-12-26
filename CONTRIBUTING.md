# Working on Vanta

## Your first contribution

Small pull requests are welcome. If a command took you two tries, show the
next reader the missing step. If you learned a motion trick, add a short,
self-contained scene to [examples](examples) and include its render command
in your pull request. A still or a short clip helps reviewers see the result.

Found a broken frame? [Open an issue](https://github.com/zgr2575/vanta/issues/new)
with the smallest scene that reproduces it, the command you ran, and what
you expected to see. Include the frame number, OS and Vanta version.
Replace private media with a small public or generated example.

## Set up a checkout

Use Node 22.18 or newer and FFmpeg with libx264. Run `npm ci`, then
`npm test`. The tests use temporary files, generated footage and short audio
signals. They exercise the compiled JS, including the worker entry point.

The core package installs without a browser. Keep optional dependencies in
their own directories. [React](extras/react), [HTML](extras/html) and the
[benchmarks](bench) each document their own installation.
The [optional x64 comparison module](docs/compare.md#optional-c-accelerator)
builds separately with `npm run build:native`. When changing it, test the
normal and accelerated paths against the same scenes and thresholds.

For [native rendering](docs/acceleration.md), keep ordinary installs
compiler-free. Exercise unavailable-module behavior as well as the built
path. Compare the actual decoded frames, including through holds, trims
and failed renders. Keep build products and shared libraries out of Git.

## Where to start

- For an authoring change, update the types, schema, loader and JSX runtime
  together. Include the smallest project that exercises the change.
- For a rendering fix, check the same frame in isolation, after seeking,
  and in a decoded MP4. Prefer pixel assertions with a tolerance to golden
  images dependent on one machine's font rasterizer.
- For a timing fix, include the last visible frame and the first frame after
  the cut. Check `frameRuns` and the segment cache. Bump the cache version in
  `src/segments.ts` when an edit changes the pixels of existing projects.
- For a speed claim, report the machine, versions, frame size, clip length
  and cache state. Include repeated timings and verify the output.

Keep pull requests focused. Describe the user-visible change, give a command
that reproduces it and include the tests you ran. For visual changes attach a
still or short clip you have permission to share. Keep large videos, private
inputs, credentials and local paths out of Git.
