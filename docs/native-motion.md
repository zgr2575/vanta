# Optional Rust animation sampling

Vanta normally samples keyframes in TypeScript. For projects with hundreds of
simultaneous animations, the renderer can evaluate a batch of tracks in Rust.
The addon is local to the package. Installing or using Vanta normally does
not require a Rust toolchain.

## Build and enable

From the Vanta package directory, run `npm run build:motion`. Use a recent
stable Rust compiler with `slice::as_chunks`, Python and a C++ toolchain for
node-gyp. Set `RUSTC` to the compiler executable if it is outside PATH.
The build compiles one Rust object, links the Node-API bridge and runs its
tests. It does not fetch Rust crates.

In PowerShell, set `$env:VANTA_NATIVE_MOTION = '1'` before rendering.
In a POSIX shell, use `export VANTA_NATIVE_MOTION=1`. Clear the variable
or set it to `0` to disable the addon. Vanta uses TypeScript if the local
binary is missing or cannot load.

## When the renderer uses it

The renderer packs tracks once when preparing the project. Keep the project
unchanged while rendering. Prepare it again after editing keys or offsets.
The public `sample()` function always uses TypeScript.

- At least 256 distinct tracks must have three or more keys. Simple tweens
  alone seldom repay the setup cost. Eligible projects can mix both kinds.
- The average active layer span across packed tracks must cover at least
  half the project. Batching would otherwise evaluate many invisible tracks.
- Packing stops at 1,048,576 keys or 65,536 shared easing coefficients.
  Out-of-budget projects and unsupported key times use TypeScript.

On a seek, Rust evaluates one frame across all packed tracks. During forward
playback it evaluates eight consecutive frames per call and advances the
interval as each track crosses a key. With round-robin workers it detects
the interval between assigned frames and samples that stride instead.
Nested starts are relative to their
parents. Reusing a track on a different local clock falls back to TypeScript
for that lookup. Shared cubic coefficients use the existing JavaScript
curves to preserve rounding.

## Verify and measure

After building the addon, run these commands from a source checkout.

```sh
npm run build
node --test dist/test/native-motion.test.js
node extras/motion/bench.mjs
```

The tests check exact scalar values, rendered bytes, inspection bounds and
seeks. The benchmark samples 1,024 tracks for 180 frames, alternates execution
order, discards four warmups and reports medians over eleven runs. Compare
`typescript` with `withSetup` for a single pass. The latter includes the
cost of packing and the JavaScript lookups. It excludes drawing, media I/O
and encoding. A faster sampler may have little effect on the entire render.
