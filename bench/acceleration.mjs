// Measure complete CLI times and verify decoded pictures, not container bytes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { cpus, release } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const string = { type: 'string' }
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  rounds: string, encoder: string, height: string, from: string, to: string,
} })
if (positionals.length > 1) throw new Error('Supply one project')
const project = resolve(positionals[0] ?? join(import.meta.dirname, '../examples/gpu.ts'))
const cli = join(import.meta.dirname, '../dist/src/cli.js')
const rounds = Number(values.rounds ?? 3)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && rounds % 2 === 1)
const env = { ...process.env }
for (const key of ['VANTA_NATIVE_ENCODE', 'VANTA_NATIVE_DECODE', 'VANTA_GPU', 'VANTA_NATIVE_MOTION']) delete env[key]
const extra = ['encoder', 'height', 'from', 'to'].flatMap(key => values[key] === undefined ? [] : ['--' + key, values[key]])
const run = (executable, args) => execFileSync(executable, args, {
  windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env,
})
const root = join(import.meta.dirname, 'out')
mkdirSync(root, { recursive: true })
const out = mkdtempSync(join(root, 'acceleration-'))
const results = {
  cpu: cpus()[0].model, node: process.version, platform: process.platform + ' ' + release(),
  ffmpeg: run('ffmpeg', ['-version']).split(/\s+/)[2], rounds, extra, samples: [],
}
console.log(out)
for (let round = 0; round <= rounds; ++round) {
  for (const mode of round % 2 ? ['native', 'portable'] : ['portable', 'native']) {
    const file = join(out, mode + '.mp4')
    const args = [cli, 'render', project, '-o', file, '--mute', '--quality', 'high', ...extra]
    if (mode === 'native') args.push('--native')
    const start = performance.now()
    const status = JSON.parse(run(process.execPath, args))
    const ms = performance.now() - start
    if (mode === 'native' && !status.native.used.length) throw new Error('No native module used: ' + JSON.stringify(status.native))
    const [video] = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,nb_frames,pix_fmt,color_space,avg_frame_rate,duration', '-of', 'json', file])).streams
    const sha256 = run('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-map', '0:v', '-f', 'hash', '-']).trim()
    const sample = { round, mode, ms, native: status.native?.used, video, sha256 }
    results.samples.push(sample)
    writeFileSync(join(out,'results.json'), JSON.stringify(results,null,2))
    console.log(round, mode, ms.toFixed(1), sample.native ?? [])
    assert.deepEqual(video, results.samples[0].video, 'Stream properties differ')
    assert.equal(sha256, results.samples[0].sha256, 'Decoded pixels differ')
  }
}
const median = mode => results.samples.filter(s => s.round && s.mode === mode).map(s => s.ms).sort((a,b) => a-b)[rounds >> 1]
const portable = median('portable'), native = median('native')
results.medianMs = { portable, native }
results.speedup = portable / native
writeFileSync(join(out, 'results.json'), JSON.stringify(results,null,2))
console.log({ portable, native, speedup: results.speedup })
