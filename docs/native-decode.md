# Optional in-process video decoding

Set `VANTA_NATIVE_DECODE=1` to try the local C++ decoder for video layers.
The addon calls FFmpeg on a worker thread and copies RGBA rows into the
reusable canvas image buffer. This avoids launching a process for each clip
clock and sending full frames through a PAM pipe. It uses CPU decoding.

For sequential playback each reader starts decoding one frame ahead as
soon as it has copied the current pixels. This overlaps decoding with
compositing. Sparse samples and single-frame renders such as `--at` read
only on demand. Stopping early waits for the outstanding read before
releasing the reader. A failed read surfaces when its sample is requested.

## Build and verify

Start in the Vanta checkout after `npm ci`. Keep `ffmpeg` and `ffprobe` on
your PATH for tests, unsupported inputs, audio and other media operations.
Use matching FFmpeg 8.1 builds for the CLI and shared libraries so the filter
and pixel conversion implementations agree. Vanta ships the addon source
without the compiled addon or FFmpeg libraries.

On Windows x64, use a C++ compiler and Python supported by node-gyp. Point
`VANTA_FFMPEG_ROOT` at the absolute path of a shared FFmpeg SDK containing
`include`, `lib` with MSVC import libraries, and `bin` with the corresponding
DLLs. The build copies the needed DLLs next to `vanta_decoder.node` under
`extras/decoder/build/Release`. In PowerShell, run

```powershell
$env:VANTA_FFMPEG_ROOT = 'C:\tools\ffmpeg-8.1-shared'
npm run build:decoder
npm run build
node --test dist/test/native-decode.test.js
$env:VANTA_NATIVE_DECODE = '1'
```

On Linux or macOS, the build uses `pkg-config` to find the development
packages for libavformat, libavcodec, libavfilter and libavutil. With those
libraries on the runtime loader's search path, run

```sh
npm run build:decoder
npm run build
node --test dist/test/native-decode.test.js
export VANTA_NATIVE_DECODE=1
```

The build test loads the addon directly and compares decoded bytes to
FFmpeg. The integration tests also count FFmpeg launches. Check that the
native tests ran without skips. Remove the opt-in variable or set it to
`0` to use the CLI for every clip.

## Clip support

The fast path targets local `.mp4`, `.m4v` and `.mov` files with zero-based
timestamps and a constant-rate first video stream encoded as 8-bit H.264
`yuv420p`. It reads stream metadata from the container header and opens
only the H.264 decoder. Native input is limited to 64 streams, 240 fps,
8,192 pixels per side and 16,777,216 pixels per frame. These limits apply to
the source even when a layer uses display scaling.

Vanta applies trims before the same frame-rate conversion, sparse selection
and Lanczos display scaling used by the CLI. It holds the final frame when
a layer outlasts its source.

Missing binaries, unsupported formats, display matrices, alpha formats,
inputs outside these limits and clips with unequal average and nominal
frame rates fall back to the CLI before the first frame. A failure after
a reader has delivered a frame stops that render to avoid repeating or
splicing samples.
