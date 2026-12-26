// Compare two built CLIs on the same multi-clip project, including process
// startup. Point both at the original JSON so asset paths resolve identically.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { cpus, release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const string = { type: 'string' }
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  baseline: string, candidate: string, from: string, to: string, at: string, encoder: string,
  full: { type: 'boolean' }, rounds: string,
} })
if (positionals.length !== 1 || !values.baseline) {
  throw new Error('node bench/media.mjs shot.json --baseline path/to/cli.js [--candidate path/to/cli.js] [--from N --at N --to N] [--encoder nvenc] [--rounds N] [--full]')
}
const file = resolve(positionals[0])
const { duration, fps, width, height } = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
const rounds = Number(values.rounds ?? 3)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2, 'Choose an odd number of timed rounds')
const from = Number(values.from ?? 0), to = Number(values.to ?? duration)
const at = Number(values.at ?? Math.floor((from + to) / 2))
assert.ok([from, to, at].every(Number.isSafeInteger) && 0 <= from && from <= at && at < to && to <= duration, 'Invalid interval')
const encoder = values.encoder ?? 'x264'
assert.ok(['x264', 'nvenc'].includes(encoder))
const builds = {
  baseline: resolve(values.baseline),
  candidate: resolve(values.candidate ?? join(import.meta.dirname, '../dist/src/cli.js')),
}
const root = join(import.meta.dirname, 'out')
await mkdir(root, { recursive: true })
const output = await mkdtemp(join(root, 'media-'))
const hash = async path => {
  const h = createHash('sha256')
  for await (const data of createReadStream(path)) h.update(data)
  return h.digest('hex')
}
const render = ['--quality', 'high', '--mute', '--encoder', encoder]
const tasks = [
  ['still', 'still', '--at', at],
  ['strip', 'strip', '--at', Math.max(from, at - 3), '--count', Math.min(7, to - Math.max(from, at - 3))],
  ['range', 'render', '--from', from, '--to', to, ...render],
]
if (values.full && (from || to !== duration)) tasks.push(['full', 'render', ...render])
const results = {
  node: process.version, cpu: cpus()[0].model, platform: process.platform + ' ' + release(),
  ffmpeg: execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split(/\s+/)[2],
  width, height, fps, duration, project: await hash(file), rounds, encoder, from, to, at, tasks: {},
  mediaModule: Object.fromEntries(await Promise.all(Object.entries(builds).map(async ([key, path]) =>
    [key, await hash(join(dirname(path), 'media.js'))]))),
}
for (const [name, action, ...params] of tasks) {
  const samples = { baseline: [], candidate: [] }
  let sha256
  for (let round = 0; round <= rounds; round++) {
    const order = Object.keys(builds)
    for (const key of round % 2 ? order.reverse() : order) {
      const dest = join(output, name + '-' + key + (action === 'render' ? '.mp4' : '.png'))
      const args = [builds[key], action, file, ...params.map(String), '-o', dest]
      const start = performance.now()
      execFileSync(process.execPath, args, { windowsHide: true })
      const elapsed = performance.now() - start
      const digest = await hash(dest)
      sha256 ??= digest
      assert.equal(digest, sha256, 'Output bytes changed for ' + name + ' in ' + output)
      if (round) samples[key].push(elapsed)
    }
  }
  const median = key => samples[key].toSorted((a, b) => a - b)[rounds >> 1]
  const baselineMs = median('baseline'), candidateMs = median('candidate')
  results.tasks[name] = { samples, baselineMs, candidateMs, speedup: baselineMs / candidateMs, sha256 }
  console.log(name, baselineMs.toFixed(1), '→', candidateMs.toFixed(1), 'ms')
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2))
}
console.log(output)
