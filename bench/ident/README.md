# Six-second logo animation

Two agents independently animated the same brief. A red-orange disc with a
centered Vanta wordmark scales up while 24 rounded rays move outward and
rotate. Both implementations use 84 px bold Arial and the same frame clock.
The target was a silent 1280 × 720 H.264 MP4 with 180 frames at 30 fps.

## Time to first verified export

One agent used [Vanta](vanta.ts) and took **20.070 s**. The other used
[Remotion](remotion.jsx) and took **38.290 s**. Each clock ran from the
agent's first command through the first MP4 that passed ffprobe checks.
Dependencies and binaries were already installed. The agents worked
concurrently on one machine.

The Remotion time includes a retry. Launching from the repository root
picked up Vanta's JSX configuration. The agent corrected the JSX import
source and launched from `bench`. With one attempt per agent, the times
reflect these two sessions, including setup mistakes. They cannot predict
how long another agent will take. The probe checked stream metadata.
Text rasterization and antialiasing can differ between engines.

## Rendering the completed projects

Each CLI ran separately, with one warmup followed by three timed launches
per engine. The order alternated each round. The timer includes process
startup, bundling where needed, drawing, encoding and child process exit.
Verification ran outside the timer. Both used CRF 18 and the `veryfast`
x264 preset. Vanta's segment cache was off.

| Median of three runs | Vanta 0.1.0 | Remotion 4.0.551 |
| --- | ---: | ---: |
| Wall time | 0.439 s | 3.957 s |
| CPU time across the process tree | 2.078 s | 9.688 s |
| Peak committed memory | 633 MiB | 1,610 MiB |
| Total processes | 4 | 31 |
| GPU utilization before / during | 0.42% / 0.00% | 0.75% / 0.29% |
| Board power before / during | 33.56 W / 33.18 W | 33.25 W / 33.20 W |
| GPU samples during each timed run | 5, 4, 5 | 42, 40, 39 |

The median wall-time ratio was **9.01×** for this short job on Windows 11
with a Core i9-14900K, RTX 5060 Ti, Node 24.14.0 and FFmpeg 8.1.
A long video or a persistent browser session changes the share of time
spent on startup.

[The Windows sampler](../measure.ps1) tracks CPU time and peak committed
memory across each job, including descendants. Committed memory can exceed
resident RAM. GPU rows show medians of per-run means from `nvidia-smi` at a
requested 100 ms interval, with about 1.2 seconds of baseline per run.
Readings cover the whole board, may repeat or lag and include other work.
These few samples cannot establish per-render GPU power or energy use.
[Results](results.json) include warmups, timed runs, baseline and post-run
summaries, and the agent timestamps.

At a hypothetical **$1 per machine-hour**, 1,000 sequential renders at
these medians would cost **$0.12 for Vanta** and **$1.10 for Remotion**.
The calculation is `median wall seconds × 1,000 ÷ 3,600 × $1`. It assumes
continuous billing and excludes billing increments, idle time, licenses,
storage, transfers, and all agent or token costs.

## Reproduce the rendering measurements

Use Windows PowerShell 5.1 or later with Node 24, Arial, FFmpeg including
libx264, ffprobe and an NVIDIA driver providing `nvidia-smi` with
`power.draw.instant`. Start at the repository root.

```powershell
npm ci
npm ci --prefix bench
.\bench\ident\reproduce.ps1
```

[The script](reproduce.ps1) runs both CLIs from `bench`, where the
Remotion dependencies live. It writes local reports and videos to
`bench/out/ident/`. Round 0 is the warmup. Take the median of rounds 1–3
for each engine. Reports generated locally contain absolute paths.

The original trial used a shared motion module. This reproduction includes
only the [two curves](motion.ts) the scene samples, an exponential approach
with a nine-frame half-life and a critically damped step reaching halfway
at frame ten. The script repeats the render measurements only. The agent
sessions were a separate, one-time observation.
