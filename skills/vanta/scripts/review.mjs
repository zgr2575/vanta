import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const usage = 'node review.mjs <shot> --out <dir> [--beats 0,30,75] [--movie out.mp4] [--loop] [--cli path/to/dist/src/cli.js]'
const maxBeats = 5
const unique = frames => [...new Set(frames)].sort((a, b) => a - b)

function findCli(path) {
  const candidates = path ? [resolve(path)] : [
    resolve(import.meta.dirname, '../../../dist/src/cli.js'),
    resolve('node_modules/@zgr2575/vanta/dist/src/cli.js'),
  ]
  const cli = candidates.find(existsSync)
  if (!cli) throw new Error('Build Vanta or supply --cli path/to/dist/src/cli.js')
  return cli
}

function analyze({ layers, fps, duration }) {
  const cuts = new Set()
  const reading = []
  const words = new Intl.Segmenter(undefined, { granularity: 'word' })
  function visit(layer, offset, limit) {
    const start = offset + (layer.start ?? 0)
    const end = Math.min(limit, start + (layer.duration ?? duration))
    if (start >= end) return
    if (start > 0) cuts.add(start)
    if (end < duration) cuts.add(end)
    if (layer.type === 'group') {
      for (const child of layer.children) visit(child, start, end)
    } else if (layer.type === 'text') {
      const count = [...words.segment(layer.text)].filter(part => part.isWordLike).length
      const seconds = (end - start) / fps
      reading.push({ id: layer.id, start, end, words: count, scheduledSeconds: seconds, wordsPerSecond: count / seconds })
    }
  }
  for (const layer of layers) visit(layer, 0, duration)
  if (!cuts.size) cuts.add(Math.floor(duration / 2))
  const sorted = unique(cuts)
  const beats = sorted.length > maxBeats
    ? Array.from({ length: maxBeats }, (_, i) => sorted[Math.round(i * (sorted.length - 1) / (maxBeats - 1))])
    : sorted
  return { beats, reading: reading.sort((a, b) => b.wordsPerSecond - a.wordsPerSecond) }
}

function main() {
  const string = { type: 'string' }
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: string, beats: string, movie: string, cli: string, loop: { type: 'boolean' }, help: { type: 'boolean' } },
  })
  if (values.help) return console.log(usage)
  if (positionals.length !== 1 || !values.out) throw new Error(usage)
  const cli = findCli(values.cli)
  const shot = resolve(positionals[0])
  const out = resolve(values.out)
  const requested = values.beats?.split(',')
  if (requested && (requested.length > maxBeats || requested.some(s => !/^\d+$/.test(s)))) {
    throw new Error(`Supply 1 to ${maxBeats} comma-separated frame numbers with --beats`)
  }
  mkdirSync(out, { recursive: true })
  if (readdirSync(out).length) throw new Error('Choose an empty --out directory to preserve existing files')
  function save(name, data) {
    writeFileSync(join(out, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
    return name
  }
  function run(command, ...args) {
    const result = spawnSync(process.execPath, [cli, command, ...args], {
      encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true,
    })
    if (result.error) throw result.error
    // Trusted scene code can log before the CLI emits its final JSON line.
    const last = result.stdout.trim().split('\n').at(-1)
    if (result.status === 0) return JSON.parse(last)
    if (command === 'check' && result.status === 1 && last) {
      try {
        const check = JSON.parse(last)
        if (check.errors > 0) return check
      } catch { /* Report the CLI error below if the last line was scene output. */ }
    }
    throw new Error(`${command} failed: ${result.stderr.trim() || result.signal || result.status}`)
  }

  const machine = {}
  const artifacts = { strips: [], inspections: [] }
  const report = { shot, machine, artifacts, hints: {}, humanReview: [] }
  try {
    const check = run('check', shot)
    artifacts.check = save('check.json', check)
    machine.check = { errors: check.errors, warnings: check.warnings, framesChecked: check.framesChecked }
    if (check.errors) throw new Error('Resolve the errors in check.json before drawing frames')

    // Freeze generated scenes once for all subsequent samples, with rebased media paths.
    const scene = join(out, 'scene.json')
    run('compile', shot, '-o', scene)
    artifacts.scene = 'scene.json'
    const project = JSON.parse(readFileSync(scene, 'utf8'))
    const { duration, fps, width, height } = project
    report.project = { duration, fps, width, height }
    const { beats, reading } = analyze(project)
    report.beats = requested ? unique(requested.map(Number)) : beats
    if (report.beats.some(frame => frame >= duration)) throw new Error(`--beats must be in 0..${duration - 1}`)
    report.hints.reading = reading.slice(0, 5)
    if (reading.length) artifacts.reading = save('reading.json', reading)
    report.hints.outsideCanvas = []
    report.humanReview.push(
      'Open the sheet. What draws the eye first, and does the final image deliver the intended message?',
      'Read each strip in order. Look for jumps, empty frames and interrupted movements at the marked beats.',
      'Read the fastest text aloud at playback speed. Check crops, contrast and occlusion at full size.',
    )
    run('sheet', scene, '--count', '9', '-o', join(out, 'sheet.png'))
    artifacts.sheet = 'sheet.png'
    const frames = unique([0, ...report.beats, duration - 1])
    const count = Math.min(7, duration)
    for (const beat of values.loop ? frames : report.beats) {
      const start = Math.max(0, Math.min(beat - 3, duration - count))
      if (artifacts.strips.some(strip => strip.start === start)) continue
      const file = `strip-${start}.png`
      run('strip', scene, '--at', String(start), '--count', String(count), '-o', join(out, file))
      artifacts.strips.push({ start, count, file })
    }
    for (const frame of frames) {
      const inspection = run('inspect', scene, '--at', String(frame))
      const file = save(`inspect-${frame}.json`, inspection)
      artifacts.inspections.push({ frame, file, issues: inspection.issues.length })
      const outside = inspection.layers.filter(b => b.x < 0 || b.y < 0 || b.x + b.width > width || b.y + b.height > height)
      if (outside.length) report.hints.outsideCanvas.push({ frame, ids: outside.slice(0, 8).map(b => b.id), total: outside.length })
    }
    if (values.loop) report.humanReview.push('Play the seam twice. Does the last-to-first step preserve direction and speed?')
    if (values.movie) {
      report.movie = resolve(values.movie)
      machine.motion = run('motion', report.movie, ...(values.loop ? ['--loop'] : []))
      machine.frameCountMatches = machine.motion.frames === duration
      report.humanReview.push('Check the largest changes and longest hold against the intended timing. Listen for sync and audio cuts.')
    }
  } catch (error) {
    report.error = error.message
    throw error
  } finally {
    save('report.json', report)
    console.log(JSON.stringify({ report: join(out, 'report.json') }))
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
