import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { cpus, release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const string = { type: 'string' }
const { values } = parseArgs({ options: {
  baseline: string, candidate: string, rounds: { ...string, default: '3' }, size: string,
} })
const sizes = { '720p': 1280, '1080p': 1920, '4k': 3840 }
const rounds = Number(values.rounds)
if (!Number.isSafeInteger(rounds) || rounds < 1 || (values.size !== undefined && !Object.hasOwn(sizes, values.size))) {
  throw Error('Expected positive integer --rounds and optional --size 720p|1080p|4k')
}
const root = resolve(import.meta.dirname, '..')
const builds = {
  baseline: resolve(values.baseline ?? join(root, 'out/public-install/node_modules/@zgr2575/vanta/dist/src/cli.js')),
  candidate: resolve(values.candidate ?? join(root, 'dist/src/cli.js')),
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function identify(cli) {
  assert.ok(existsSync(cli) && statSync(cli).isFile(), 'Missing CLI file ' + cli)
  const dir = dirname(cli)
  const pkg = join(dir, '../../package.json')
  const version = existsSync(pkg) ? JSON.parse(readFileSync(pkg)).version : undefined
  // The entry point can stay identical while the renderer changes.
  const files = readdirSync(dir).filter(file => /\.c?js$/.test(file)).sort()
  const modules = files.map(file => [file, sha256(readFileSync(join(dir, file)))])
  return { version, cliSha256: sha256(readFileSync(cli)), modulesSha256: sha256(JSON.stringify(modules)) }
}

const fps = 24
const frames = 2 * fps
const chunk = frames / 2
const encoding = ['--crf', '18', '--preset', 'veryfast', '--workers', '1', '--mute']
function dashboard(width, changed) {
  const move = (a, b) => ({ keyframes: [[0, a], [frames - 1, b]] })
  const rect = (id, x, y, width, height, fill, radius = 0) =>
    ({ type: 'rect', id, x, y, width, height, fill, radius })
  const label = (id, text, x, y, fontSize, color = '#f6f9ff', fontWeight = 400) =>
    ({ type: 'text', id, text, x, y, fontFamily: 'Arial', fontSize, color, fontWeight, wrap: false })
  const mint = '#61e4c0'
  const grey = '#a3b6cf'
  const cards = ['Requests', 'Latency', 'Uptime'].map((title, i) => ({
    type: 'group', id: 'metric-' + i, x: 64 + i * 390, y: move(130 + 8 * i, 106),
    children: [
      rect('tile-' + i, 0, 0, 372, 138, '#19283e', 16),
      label('name-' + i, title, 24, 20, 19, grey),
      label('value-' + i, ['12,864', '42 ms', '99.98%'][i], 24, 56, 44, '#ffffff', 700),
      ...Array.from({ length: 12 }, (_, j) => {
        const h = 12 + (j * 37 + i * 23) % 62
        return rect(`spark-${i}-${j}`, 226 + j * 10, 104 - h, 6, h, i === 1 ? '#a89af6' : mint, 3)
      }),
    ],
  }))
  const bars = Array.from({ length: 32 }, (_, i) => {
    const a = 30 + i * 71 % 160
    const b = 80 + i * 43 % 150
    return rect('bar-' + i, 102 + i * 34, move(604 - a, 604 - b), 23, move(a, b), mint, 5)
  })
  // Scale the complete design, including type, about its center.
  const height = width * 9 / 16
  return { width, height, fps, duration: frames, background: '#0c1525', layers: [{
    type: 'group', id: 'dashboard', width: 1280, height: 720, scale: width / 1280,
    x: (width - 1280) / 2, y: (height - 720) / 2,
    children: [
      label('title', 'Network overview', 64, 34, 38, '#ffffff', 700),
      { type: 'ellipse', id: 'dot', x: 1100, y: 51, width: 14, height: 14, fill: mint },
      label('status', 'Online', 1128, 44, 21, mint), ...cards,
      rect('panel', 64, 288, 1152, 386, '#19283e', 16),
      label('chart', 'Throughput', 100, 313, 25, '#ffffff', 700),
      { ...label('period', changed ? 'Last 24 hours' : 'Last 12 hours', 1020, 316, 20, grey), start: chunk },
      ...Array.from({ length: 5 }, (_, i) => rect('rule-' + i, 100, 364 + i * 60, 1080, 1, '#34445a')),
      ...bars,
      ...['00:00', '06:00', '12:00', '18:00', '24:00'].map((t, i) => label('tick-' + i, t, 100 + i * 257, 624, 17, grey)),
    ],
  }] }
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', windowsHide: true })
const environment = {
  os: process.platform + ' ' + release(), arch: process.arch, cpu: cpus()[0]?.model, node: process.version,
  ffmpeg: run('ffmpeg', ['-version']).split(/\s+/)[2],
  baseline: identify(builds.baseline), candidate: identify(builds.candidate),
}
const out = join(import.meta.dirname, 'out')
mkdirSync(out, { recursive: true })
const dir = mkdtempSync(join(out, 'release-'))
function save(name, data) {
  const json = JSON.stringify(data, null, 2) + '\n'
  writeFileSync(join(dir, name), json)
  return sha256(json)
}
const fixtures = {}
for (const size of values.size ? [values.size] : Object.keys(sizes)) {
  const scene = dashboard(sizes[size], false)
  fixtures[size] = {
    width: scene.width, height: scene.height,
    originalSha256: save(size + '.json', scene),
    changedSha256: save(size + '-changed.json', dashboard(sizes[size], true)),
  }
}
console.log('Results in', join(dir, 'results.json'))

const samples = []
function measure(round, build, name, args, file) {
  const start = performance.now()
  const stdout = run(process.execPath, [builds[build], ...args])
  const ms = +(performance.now() - start).toFixed(3)
  const sample = { round, build, name, ms }
  if (file) {
    sample.bytes = statSync(file).size
    const { segments } = JSON.parse(stdout)
    if (segments) {
      const { hits, rendered, total, reused } = segments
      sample.segments = { hits, rendered, total, reused }
    }
  }
  if (round) samples.push(sample)
  return sample
}

function trial(round, build, size) {
  const prefix = join(dir, `${round}-${build}-${size}`)
  const source = join(dir, size + '.json')
  const cache = ['--cache', prefix + '-cache', '--chunk', String(chunk)]
  const outputs = {}
  for (const mode of ['continuous', 'still', 'fresh', 'repeat', 'changed']) {
    const file = prefix + '-' + mode + (mode === 'still' ? '.png' : '.mp4')
    const project = mode === 'changed' ? join(dir, size + '-changed.json') : source
    const args = mode === 'still' ? ['still', project, '--at', String(chunk)]
      : ['render', project, ...encoding, ...(mode === 'continuous' ? [] : cache)]
    const sample = measure(round, build, size + '/' + mode, [...args, '-o', file], file)
    const hits = { fresh: 0, repeat: 2, changed: 1 }[mode]
    if (hits !== undefined) {
      assert.deepEqual(sample.segments, { hits, rendered: 2 - hits, total: 2, reused: mode === 'repeat' }, sample.name)
    }
    outputs[mode] = file
  }
  return outputs
}

// Decode every distinct file once. Repeated exports and trials often have identical bytes.
const decoded = new Map()
function inspect(file, { width, height }) {
  const key = sha256(readFileSync(file))
  if (!decoded.has(key)) {
    const still = file.endsWith('.png')
    const video = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,codec_name,avg_frame_rate,pix_fmt', '-of', 'json', file])).streams[0]
    assert.equal(video.codec_name, still ? 'png' : 'h264', file)
    if (!still) {
      assert.equal(video.avg_frame_rate, fps + '/1', file)
      assert.equal(video.pix_fmt, 'yuv420p', file)
    }
    const md5 = run('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v:0', '-fps_mode', 'passthrough',
      '-pix_fmt', still ? 'rgba' : 'yuv420p', '-f', 'framemd5', '-'])
    const hashes = md5.split(/\r?\n/).filter(line => line.startsWith('0,')).map(line => line.split(',').at(-1).trim())
    decoded.set(key, { video, hashes })
  }
  const { video, hashes } = decoded.get(key)
  assert.equal(video.width, width, file)
  assert.equal(video.height, height, file)
  assert.equal(hashes.length, file.endsWith('.png') ? 1 : frames, file)
  assert.equal(new Set(hashes).size, hashes.length, 'Unexpected held frame in ' + file)
  return hashes
}

// On a mismatch, compare all RGBA pixels row by row without buffering a 4K movie.
async function pixelDiff(left, right, { width, height }, count) {
  const child = spawn('ffmpeg', ['-v', 'error', '-xerror', '-i', left, '-i', right, '-filter_complex',
    '[0:v]format=rgba[a];[1:v]format=rgba[b];[a][b]hstack', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
  const exit = once(child, 'close')
  const row = width * 4
  let tail = Buffer.alloc(0)
  let rows = 0, changedPixels = 0, maxChannelDelta = 0
  for await (const buffer of child.stdout) {
    const data = tail.length ? Buffer.concat([tail, buffer]) : buffer
    let i = 0
    while (i + 2 * row <= data.length) {
      const a = data.subarray(i, i + row)
      const b = data.subarray(i + row, i + 2 * row)
      if (!a.equals(b)) {
        for (let j = 0; j < row; j += 4) {
          if (a.readUInt32LE(j) === b.readUInt32LE(j)) continue
          changedPixels++
          for (let c = j; c < j + 4; c++) maxChannelDelta = Math.max(maxChannelDelta, Math.abs(a[c] - b[c]))
        }
      }
      rows++
      i += 2 * row
    }
    tail = data.subarray(i)
  }
  assert.equal((await exit)[0], 0, 'FFmpeg pixel comparison failed')
  assert.equal(rows, height * count)
  assert.equal(tail.length, 0)
  return { changedPixels, maxChannelDelta }
}

const quality = []
const deltas = new Map()
async function verify(round, size, outputs) {
  const fixture = fixtures[size]
  for (const build of Object.keys(builds)) {
    const { fresh, repeat, changed } = outputs[build]
    const original = inspect(fresh, fixture)
    const edited = inspect(changed, fixture)
    assert.deepEqual(inspect(repeat, fixture), original, 'Cached repeat changed pixels')
    assert.deepEqual(edited.slice(0, chunk), original.slice(0, chunk), 'Unedited chunk changed')
    assert.notDeepEqual(edited.slice(chunk), original.slice(chunk), 'Missing edit')
  }
  for (const [mode, left] of Object.entries(outputs.baseline)) {
    const right = outputs.candidate[mode]
    const a = inspect(left, fixture)
    const b = inspect(right, fixture)
    const changedFrames = a.filter((hash, i) => hash !== b[i]).length
    const baselineMd5ListSha256 = sha256(a.join('\n'))
    const candidateMd5ListSha256 = sha256(b.join('\n'))
    const key = baselineMd5ListSha256 + candidateMd5ListSha256
    if (changedFrames && !deltas.has(key)) deltas.set(key, await pixelDiff(left, right, fixture, a.length))
    const diff = deltas.get(key) ?? { changedPixels: 0, maxChannelDelta: 0 }
    quality.push({ round, name: size + '/' + mode, frames: a.length, changedFrames, ...diff,
      baselineMd5ListSha256, candidateMd5ListSha256 })
  }
}

const start = performance.now()
for (let round = 0; round <= rounds; round++) {
  const order = round % 2 ? ['baseline', 'candidate'] : ['candidate', 'baseline']
  for (const build of order) measure(round, build, 'startup', ['--help'])
  for (const size of Object.keys(fixtures)) {
    const outputs = {}
    for (const build of order) outputs[build] = trial(round, build, size)
    if (round) await verify(round, size, outputs)
    console.log(round || 'warmup', size, order.join(' then '))
    if (!round) break // Warm each CLI once at the first selected resolution.
    order.reverse()
  }
}

function median(name, build) {
  const times = samples.filter(s => s.name === name && s.build === build).map(s => s.ms).sort((a, b) => a - b)
  const mid = Math.floor(times.length / 2)
  return times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2
}
const medians = {}
for (const name of new Set(samples.map(s => s.name))) {
  const baselineMs = median(name, 'baseline')
  const candidateMs = median(name, 'candidate')
  medians[name] = { baselineMs, candidateMs, speedup: +(baselineMs / candidateMs).toFixed(3) }
}
const elapsedMs = Math.round(performance.now() - start)
for (const [build, cli] of Object.entries(builds)) {
  assert.deepEqual(identify(cli), environment[build], build + ' changed during the benchmark. Rerun with stable builds.')
}
save('results.json', { environment, rounds, fps, frames, chunk, encoding, fixtures, elapsedMs, medians, samples, quality })
console.table(medians)
const differences = quality.filter(q => q.changedFrames)
console.log(`${elapsedMs} ms, ${differences.length} of ${quality.length} comparisons differ`)
if (differences.length) {
  console.table(differences.map(({ round, name, changedFrames, changedPixels, maxChannelDelta }) =>
    ({ round, name, changedFrames, changedPixels, maxChannelDelta })))
  process.exitCode = 1
}
