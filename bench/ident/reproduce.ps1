# Use bench as the project root for both renderers, regardless of the caller's cwd.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    New-Item -ItemType Directory -Force -Path 'out/ident','out/public' | Out-Null
    $commands = @{
        vanta = @('../dist/src/cli.js', 'render', 'ident/vanta.ts', '-o', 'out/ident/vanta.mp4',
                  '--preset', 'veryfast', '--crf', '18')
        remotion = @('node_modules/@remotion/cli/remotion-cli.js', 'render', 'ident/remotion.jsx',
                     'Ident', 'out/ident/remotion.mp4', '--public-dir=out/public', '--crf=18',
                     '--x264-preset=veryfast', '--muted', '--log=error')
    }

    # Warm up once, then alternate which engine goes first.
    foreach ($round in 0..3) {
        $order = if ($round % 2) { 'remotion', 'vanta' } else { 'vanta', 'remotion' }
        foreach ($engine in $order) {
            $report = "out/ident/$engine-$round.json"
            & .\measure.ps1 -Program node -Arguments $commands[$engine] -OutputFile $report
            if ($LASTEXITCODE -ne 0) { throw "$engine failed during round $round" }

            $video = "out/ident/$engine.mp4"
            $probe = & ffprobe -v error -show_entries stream=codec_name,width,height,nb_frames,avg_frame_rate -of json $video
            if ($LASTEXITCODE -ne 0) { throw "Failed to probe $video" }
            $streams = (ConvertFrom-Json -InputObject ($probe -join ' ')).streams
            $track = $streams[0]
            if ($streams.Count -ne 1 -or $track.codec_name -ne 'h264' -or
                $track.width -ne 1280 -or $track.height -ne 720 -or
                $track.nb_frames -ne '180' -or $track.avg_frame_rate -ne '30/1') {
                throw "Unexpected output format for $video"
            }
            $run = Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
            Write-Host "$engine round $round took $($run.wallSeconds) s"
        }
    }
} finally {
    Pop-Location
}
