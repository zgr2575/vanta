// Run after npm ci at the repo root. Only this benchmark holds all 120
// source frames (422 MiB), so FFmpeg can be timed without redrawing them.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { inspect, loadProject, prepare, renderRange } from '../dist/src/index.js'
import { ffmpeg } from '../dist/src/ffmpeg.js'
import { scenes } from './scenes.mjs'

process.chdir(import.meta.dirname)
mkdirSync('out/profile', { recursive: true })
const dir = 'out/profile/'
const { width, height, fps, duration } = scenes.text
const cli = (...args) => execFileSync(process.execPath, ['../dist/src/cli.js', ...args])
const results = {}

async function measure(name, fn, count = 5) {
  await fn()
  const samples = []
  for (let i = 0; i < count; i++) {
    const start = performance.now()
    await fn()
    samples.push(performance.now() - start)
  }
  results[name] = samples
  return +samples.toSorted((a, b) => a - b)[Math.floor(count / 2)].toFixed(2)
}

const source = dir + 'text.json'
writeFileSync(source, JSON.stringify(scenes.text))
console.log('Median ms (one warmup, five trials). Fresh CLI vs loaded API')
console.table({
  'node -e': await measure('node', () => execFileSync(process.execPath, ['-e', 'void 0'])),
  'vanta --help': await measure('help', () => cli('--help')),
  'vanta inspect': await measure('inspect', () => cli('inspect', source)),
  'API inspect incl JSON': await measure('hot', async () => inspect(await loadProject(source), dir, 0)),
})

const frames = Array.from({ length: duration }, () => Buffer.allocUnsafe(width * height * 4))
async function replay(output) {
  const { child, done } = ffmpeg([
    '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s:v', `${width}x${height}`,
    '-framerate', String(fps), '-i', 'pipe:0', '-map', '0:v:0', '-an',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'veryfast',
    '-movflags', '+faststart', output,
  ])
  try {
    for (const frame of frames) {
      await new Promise((resolve, reject) => {
        child.stdin.write(frame, err => err ? reject(err) : resolve())
      })
    }
  } finally {
    child.stdin.end()
    const error = await done
    if (error) throw error
  }
}

function hash(file) {
  return execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'hash', '-']).toString()
}

const orbit = await loadProject('../examples/orbit.tsx')
const rows = {}
for (const [name, project] of Object.entries({ text: scenes.text, chart: scenes.chart, orbit: { ...orbit, duration } })) {
  const base = dir + name
  writeFileSync(base + '.json', JSON.stringify(project))
  const { draw } = await prepare(project, dir)
  for (const [i, frame] of frames.entries()) draw(i).canvas.data().copy(frame)
  // These timings overlap in production. Don't sum them or infer CPU shares.
  rows[name] = {
    draw: await measure(name + '.draw', () => {
      for (let i = 0; i < duration; i++) draw(i).canvas.data()
    }),
    pipeAndEncode: await measure(name + '.pipe', () => replay(base + '-pipe.mp4')),
    fullAPI: await measure(name + '.api', () => renderRange(project, dir, base + '-api.mp4')),
    fullCLI: await measure(name + '.cli', () => cli('render', base + '.json', '-o', base + '-cli.mp4')),
  }
  const expected = hash(base + '-pipe.mp4')
  for (const mode of ['api', 'cli']) assert.equal(hash(base + '-' + mode + '.mp4'), expected)
}
console.log(`Median ms for ${duration} frames, ${width}x${height} @ ${fps} fps. Separate runs, non-additive.`)
console.table(rows)
writeFileSync(dir + 'results.json', JSON.stringify({
  cpu: cpus()[0].model, os: process.platform, node: process.version,
  ffmpeg: execFileSync('ffmpeg', ['-version']).toString().split(/\s+/)[2], results,
}, null, 2))
