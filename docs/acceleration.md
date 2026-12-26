# Accelerating a Vanta render

The ordinary installation still uses Skia and the FFmpeg executable. Four
optional local modules move specific tasks out of the JavaScript loop.
Build the parts you can use. Keep the FFmpeg and ffprobe commands on PATH.

| Module | Work it can take over | When the regular pipeline runs |
| --- | --- | --- |
| [Motion](native-motion.md) | Rust samples large batches of keyframes across layers | Simple tweens, small scenes or few simultaneous tracks |
| [GPU](gpu.md) | Direct3D 11 draws opaque pixel-aligned rectangles and clipped groups on Windows | Text, footage, curves, transforms that need filtering, or small jobs |
| [Decoder](native-decode.md) | FFmpeg libraries decode local H.264 footage on background threads | Other codecs, alpha, rotation, uncertain timing or unsupported files |
| Encoder | FFmpeg libraries convert RGBA and write H.264 in process | WebM, ProRes or a missing compatible library or encoder |

GPU drawing and hardware video encoding are independent choices. A film
with text and footage can use the native decoder and encoder while Skia
draws its layers. To try NVIDIA encoding use `--encoder nvenc`. It has
its own quality settings and cannot use the x264 segment cache.

## Build locally

From a trusted checkout, use Node 22.18+, npm and `npm ci`. The modules
need Python and a C++20 toolchain compatible with node-gyp. Motion also
needs a current stable Rust compiler on PATH or an absolute `RUSTC` path.
The Rust source builds without Cargo dependencies.

For both codec modules use a **shared FFmpeg 8.1 SDK**. A standalone
`ffmpeg.exe` does not include the header files and import libraries.
Use a build that offers the encoders you need. On Windows x64, set
`VANTA_FFMPEG_ROOT` to the SDK directory, which must contain `include`,
`lib` (MSVC import libraries) and `bin` (matching DLLs). Both builds
copy their DLLs into the corresponding local build directories. Keep the
SDK and CLI versions aligned for comparable colors and timing.

```powershell
$env:VANTA_FFMPEG_ROOT = 'C:\tools\ffmpeg-8.1-shared'
npm run build:fast
node dist/src/cli.js native
node dist/src/cli.js render examples/gpu.ts --native -o out/tiles.mp4
```

The combined build targets Windows x64 with a Direct3D 11 device. It runs
each module's own tests and includes the optional
[pixel comparison accelerator](compare.md#optional-c-accelerator).
For a smaller installation use individual commands.

```sh
npm run build:motion
npm run build:decoder
npm run build:encoder
npm run build:gpu
```

For an installed local package, use the same scripts inside that package,
for example `npm --prefix node_modules/@zgr2575/vanta run build:motion`.
Reinstalling dependencies may remove local builds. The release includes
source only. No FFmpeg binary or SDK is bundled.

Windows x64 is the tested configuration. The decoder's Unix build uses
pkg-config. The encoder uses standard include and library search paths or
the SDK prefix. Other systems can always use regular rendering.

## Check which modules ran

`vanta native` lists available local builds. Pass `--native` to `render`
or `batch` to request acceleration. `still`, `inspect`, `sheet` and
`strip` can also use native decoding and motion sampling. Inspect the
returned `native.used` array. A missing module or a scene that cannot
use one can produce an empty array. A project with several clips can
use a module for one clip and report a fallback for another.

For programmatic use, call `enableNative()` from `@zgr2575/vanta` once
before preparing or rendering the project. It sets process-wide defaults.
`nativeStatus()` reports usage in the current process, accumulated across
calls. To restrict a job, set only the relevant environment flags in a
fresh process. Use `1` to enable or `0` to override `--native` and turn off
a specific module.

- `VANTA_NATIVE_MOTION`
- `VANTA_NATIVE_DECODE`
- `VANTA_NATIVE_ENCODE`
- `VANTA_GPU` also accepts `auto`, the default with `--native`. Use
  `1` to force a hardware attempt even for a small compatible scene.

The in-process encoder uses two bounded RGBA staging frames with padded
rows. One can be filled while a background thread converts the other to
YUV and sends it to libx264 or NVENC. It preserves a held picture by
submitting the converted pixels multiple times. The regular FFmpeg
executable handles a final audio mix when needed without re-encoding the
picture. A failed setup may fall back before the first frame. Later errors
stop that export and leave the previous destination in place.

Fresh outputs and cached renders have different costs. Native cache
entries include enabled module modes and build hashes. Share the same
builds and libraries across machines for a distributed render. Start a
fresh cache after changing external FFmpeg libraries or graphics drivers.

## Measure your scene

```sh
node bench/acceleration.mjs examples/gpu.ts
node bench/acceleration.mjs film.json --from 100 --to 220 --encoder nvenc
```

The [benchmark](../bench/acceleration.mjs) starts a fresh process each
time. It checks the dimensions, frame count, timing and decoded video
hashes after every export. It stops if the outputs differ. Use
`npm run bench:gpu` and `npm run bench:motion` to isolate drawing and curve
sampling. Those two numbers exclude encoding. Compare a typical full
export before choosing a production workflow.
