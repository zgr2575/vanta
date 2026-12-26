import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, release } from 'node:os'
import { resolve } from 'node:path'
import { html } from './hyperframes.mjs'
import { scenes } from './scenes.mjs'
import { verify } from './verify.mjs'

process.chdir(import.meta.dirname)
const renderers = {
  vanta: (name, out) => ['../dist/src/cli.js', 'render', `out/${name}/scene.json`, '-o', out,
    '--crf', '18', '--preset', 'veryfast'],
  remotion: (name, out) => ['node_modules/@remotion/cli/remotion-cli.js', 'render', 'remotion.jsx', name, out,
    '--crf=18', '--x264-preset=veryfast', '--muted', '--log=error', '--public-dir=out/public'],
  hyperframes: (name, out) => ['node_modules/hyperframes/bin/hyperframes.mjs', 'render', `out/${name}`,
    '-o', out, '--crf', '18', '--quiet'],
}
const [, , count = '3', ...selected] = process.argv
const engines = selected.length ? selected : Object.keys(renderers)
if (!/^[1-9]\d*$/.test(count) || engines.some(name => !Object.hasOwn(renderers, name))) {
  throw Error('Usage: node run.mjs [repeats] [vanta remotion hyperframes]')
}

function prepare() {
  const { width, height, fps, duration } = scenes.overlay
  mkdirSync('out/public', { recursive: true })
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i',
    `testsrc2=s=${width}x${height}:r=${fps}`, '-frames:v', String(duration),
    '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-g', String(fps), 'out/public/signal.mp4'])
  for (const [name, scene] of Object.entries(scenes)) {
    const dir = 'out/' + name
    mkdirSync(dir, { recursive: true })
    if (name === 'overlay') copyFileSync('out/public/signal.mp4', dir + '/signal.mp4')
    writeFileSync(dir + '/index.html', html(scene))
    writeFileSync(dir + '/scene.json', JSON.stringify(scene, null, 2))
  }
}

prepare()
const pkg = path => JSON.parse(readFileSync(path + '/package.json')).version
const environment = {
  os: process.platform + ' ' + release(),
  cpu: cpus()[0].model,
  node: process.version,
  ffmpeg: execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split(/\s+/)[2],
  vanta: pkg('..'),
  remotion: pkg('node_modules/remotion'),
  hyperframes: pkg('node_modules/hyperframes'),
}
console.log(environment)
const samples = []
for (let round = 0; round <= Number(count); round++) {
  for (const name of Object.keys(scenes)) {
    for (let i = 0; i < engines.length; i++) {
      const engine = engines[(i + round) % engines.length]
      const path = resolve('out', `${engine}-${name}.mp4`)
      const args = renderers[engine](name, path)
      const start = performance.now()
      execFileSync(process.execPath, args, {
        stdio: ['ignore', 'inherit', 'inherit'],
        env: { ...process.env, DO_NOT_TRACK: '1', HYPERFRAMES_TELEMETRY_DISABLED: '1' },
      })
      const ms = Math.round(performance.now() - start)
      verify(path, scenes[name])
      console.log(`${round || 'warmup'}  ${engine}  ${name}  ${ms}ms`)
      if (round) samples.push({ round, engine, name, ms })
      writeFileSync('out/samples.json', JSON.stringify({ environment, samples }, null, 2))
    }
  }
}

for (const name of Object.keys(scenes)) {
  console.log(name, 'median (ms)')
  for (const engine of engines) {
    const times = samples.filter(s => s.engine === engine && s.name === name).map(s => s.ms)
    times.sort((a, b) => a - b)
    const mid = Math.floor(times.length / 2)
    const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2
    console.log(engine, median)
  }
}
