<h1 align="center">Vanta</h1>

<p align="center"><strong>Video from code, for developers and agents.</strong></p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#give-an-agent-a-brief">Agent skill</a> ·
  <a href="#open-an-example">Examples</a> ·
  <a href="#render-times">Benchmarks</a> ·
  <a href="docs/workflows.md">Docs</a> ·
  <a href="#contribute">Contribute</a>
</p>

[![Switch — a Vanta launch film. A single animated festival poster becomes twelve city editions. Open the full 44-second film with sound.](https://raw.githubusercontent.com/zgr2575/vanta/main/assets/switch.webp)](https://github.com/zgr2575/vanta/releases/download/v0.5.0/Vanta-Switch.mp4)

<p align="center">
  <strong><a href="https://github.com/zgr2575/vanta/releases/download/v0.5.0/Vanta-Switch.mp4">▶ Switch · 44 seconds with sound</a></strong>
  &nbsp; · &nbsp; <a href="https://github.com/zgr2575/vanta/releases/download/v0.5.0/Vanta-Switch-4K.mp4">Download 4K</a>
  &nbsp; · &nbsp; <a href="docs/switch.md">How it was made</a>
</p>

Write a scene in **TypeScript, JSX or JSON**. Skia draws each frame and
FFmpeg encodes the video. The core renderer runs without a browser or React.

In *Switch*, the brief changes from one city to twelve. A layer named
`city` lets the agent find the text, measure its bounds and render every
edition from [one template](docs/batch.md).

Enjoyed *Switch*? Give [Vanta](https://github.com/zgr2575/vanta) a **★ Star**
on GitHub or [help build the next release](#contribute).

## Quick start

You'll need **Node.js 22.18+** and **FFmpeg** with `libx264`. Put `ffmpeg` and
`ffprobe` on your PATH. In a Node project, install the release and render the
three-second knot below.

```sh
npm install https://github.com/zgr2575/vanta/releases/download/v0.6.0/zgr2575-vanta-0.6.0.tgz
npx vanta render node_modules/@zgr2575/vanta/examples/filaments.ts -o knot.mp4
```

[Start from a clone](docs/workflows.md#preview-from-a-checkout) ·
[Write your first scene](docs/authoring.md) ·
[Try a small JSON example](docs/workflows.md#a-scene-you-can-edit)

## Give an agent a brief

Install the bundled skill into your project's skills directory.

```sh
npx vanta skill --install .agents/skills
```

Then try this in a coding agent that supports skills.

> Use $vanta to make a launch film for this project. Pick a real task our
> users care about. Show the result, then give them one way to try it.

The skill guides your agent through research, art direction and storyboarding.
Your agent reviews each section with the preceding cut. The finishing tool
rechecks approved frames, mixes local audio and verifies the exported MP4.
You supply the agent and any media tools it needs.

[Skill guide](skills/vanta/SKILL.md) · [Read-only MCP tools](docs/agents.md) ·
[Review a finished film](skills/vanta/references/delivery.md)

## Open an example

| [Light paths](examples/filaments.ts) | [Product UI](examples/reflow.ts) | [Orbit](examples/orbit.tsx) |
| :---: | :---: | :---: |
| [![A ribbon of colored light forming a knot](assets/filaments.jpg)](examples/filaments.ts) | [![An expanded delivery window in an animated list](assets/reflow.jpg)](examples/reflow.ts) | [![A moon crossing a rotating wireframe sun](assets/orbit.jpg)](examples/orbit.tsx) |
| [Draw a curve](docs/kit/filaments.md) | [Pin a moving label](docs/kit/ui.md) | [Watch the loop](https://github.com/zgr2575/vanta/releases/download/v0.1.0/orbit.mp4) |

- **Direct the shot** with [camera moves](docs/kit/camera.md), [type](docs/kit/type.md), [masks](docs/masks.md), [3D objects](docs/kit/objects.md) and [sound](docs/kit/audio.md).
- **Catch mistakes** with [layout checks, frame strips and pixel comparisons](docs/workflows.md#inspect-before-exporting).
- **Ship more versions** with [batch overrides](docs/batch.md), [cached renders](docs/segments.md) and [4K or transparent exports](docs/formats.md).

## Render times

**Try [native acceleration](docs/acceleration.md)** for dense motion
graphics and video-heavy projects. Optional modules add Rust keyframe
sampling, Windows GPU compositing and in-process FFmpeg decoding and
encoding. Run `npx vanta native` to check what's installed.

With those modules enabled, the [7,200-tile animation](examples/gpu.ts)
exported in **0.52 s** instead of 1.29 s. The full *Switch* picture took
**19.54 s** instead of 23.23 s. Both paths used the same NVIDIA encoder.
[See the paired runs](bench#measure-native-render-acceleration).

| Earlier H.264 tests | Vanta | Remotion |
| --- | ---: | ---: |
| [6-second logo · 720p](bench/ident) | **0.439 s** | 3.957 s |
| [36-second film · 1080p](bench/showcase) | **7.33 s** | 22.46 s |

Both tests ran on a Windows PC with a Core i9-14900K and CPU encoding.
The logo figures are medians of three fresh CLI launches with Vanta 0.1.0
and Remotion 4.0.551. The longer film used one timed export each after
rehearsal. Startup weighs more on short jobs. [See the raw measurements
and reproduce the tests](bench).

Vanta reads independent video clips in parallel. For heavy visual regression
tests on x64, you can [build the optional C++ pixel comparator](docs/compare.md#optional-c-accelerator).

Vanta uses its own layer model. Existing Remotion projects require a port.
See the [optional React adapter](extras/react) and [HTML workflow](extras/html).

## Contribute

**First pull request?** A clearer sentence in the docs or a small scene
that teaches one motion trick is a great place to start.

- [Share an example](CONTRIBUTING.md#your-first-contribution) that other people can edit and render.
- [Report a bug](https://github.com/zgr2575/vanta/issues/new) with a tiny scene and the frame where it goes wrong.
- [Pick an open issue](https://github.com/zgr2575/vanta/issues) or [run the benchmarks](bench) on your machine.

For code changes, run `npm ci` and `npm test` from a clone. Only run trusted
scenes because TypeScript and JSX execute with your user permissions.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) ·
[Third-party notices](THIRD-PARTY-NOTICES.txt) · [Releases](https://github.com/zgr2575/vanta/releases)
