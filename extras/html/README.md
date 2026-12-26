# HTML clips for Vanta

Use Chromium's layout and CSS engine for a shot, then put the resulting silent,
opaque H.264 MP4 on a normal Vanta video layer. This optional package runs
separately. Vanta itself never imports Playwright or launches a browser.

## Render the demo

Use Node 22.18+ and FFmpeg with `libx264` on PATH. From the repository root,
install this directory's dependencies. This step downloads no browser.

```sh
cd extras/html
npm ci
```

Point `VANTA_CHROMIUM` at a Chromium executable or pass `--chromium /path/to/executable`
to the CLI. Alternatively, run `npm run browser` here to install Playwright's
matching Chromium headless shell. For a package-local browser, set
`PLAYWRIGHT_BROWSERS_PATH=0` in your environment for both install and render.
Otherwise Playwright uses its usual browser cache.

```sh
node cli.mjs demo.html -o out/perigee.mp4 --width 1280 --height 720 --fps 30 --frames 120
```

The CLI prints the layer as JSON with an absolute `src`. For a portable project,
save this as `scene.json` alongside `demo.html`. Vanta resolves relative media
paths from the project file. Use the same frame rate to preserve every sample.

```json
{
  "width": 1280, "height": 720, "fps": 30, "duration": 120,
  "layers": [
    { "id": "perigee", "type": "video", "src": "out/perigee.mp4", "duration": 120 }
  ]
}
```

From Node ESM, the same function returns a layer ready for `project.layers`.
Paths passed to the function are relative to the working directory. The default
layer ID is the output filename without its extension. Change it if needed to
keep IDs unique.

```js
import { renderHtml } from './render.mjs'

const layer = await renderHtml({
  input: 'demo.html', output: 'out/perigee.mp4', frames: 120,
  width: 1280, height: 720, fps: 30, chromiumPath: process.env.VANTA_CHROMIUM,
})
```

## Timing and assets

- The viewport defaults to 1280 × 720 at device scale 1. Use even dimensions
  from 2 to 16384, a positive frame rate up to 240 (default 30), and a positive
  integer `frames`. Frame zero is the start. The end time is exclusive.
- The renderer pauses document animations and seeks them to
  `frame * 1000 / fps` milliseconds. CSS delays, easing and iterations still
  apply. The hook below runs once per frame after initial font loading. The
  renderer awaits its promise, samples animations again and waits for
  `document.fonts.ready` before capturing the viewport.

  ```js
  window.renderFrame = async (frame, fps) => {
    document.querySelector('time').textContent = (frame / fps).toFixed(3)
  }
  ```

- Keep CSS, scripts, images and web fonts beside the entry HTML or beneath it.
  For example, use `@font-face { font-family: Display; src: url('./display.woff2') }`.
  Local files share a virtual origin rooted at the HTML directory. No HTTP
  server is required. Wait for dynamic resources such as `image.decode()` in
  your hook. Each frame's hook and font wait have a combined 30-second limit.
- Use the supplied frame number for canvas drawing and other scripted motion.
  Wall clocks, timers, randomness, nested documents, scroll timelines and
  video playback are outside the frame clock. Use ordinary time-based CSS
  animations in the top document. Pin the browser and bundle fonts for
  consistent results across machines.
- Screenshots stream to FFmpeg with backpressure. No frame sequence is saved
  in memory or on disk. The completed file replaces the destination on success.
  Set a CSS background for predictable colors. The clip has no transparency
  or audio track. Add audio separately in Vanta.

## Trust and testing

Only render HTML and assets you trust. Scripts execute in a fresh, temporary
headless browser profile. The context runs offline with service workers blocked
and local request interception. These controls provide no security boundary for
hostile code. Do not point this at untrusted downloads or sensitive directories.

Run `npm test` here with the browser configured and both `ffmpeg` and `ffprobe`
on PATH. The integration test decodes a tiny clip to check CSS and async hook
timing, verifies the stream format and checks cleanup after a failed frame.
