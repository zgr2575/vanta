#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loadProject, ProjectError, walk } from './load.js'
import { parseFrame } from './time.js'
import { outputProject } from './output.js'
import { enableNative, nativeStatus } from './native.js'

const help = `vanta <command> <project.json | project.ts | project.tsx>

  render    -o movie.mp4|.webm|.mov [--workers N] [--crf 18] [--preset veryfast] [--mute]
            [--draft | --scale 2 | --height 2160] [--fps 60] [--from 0 --to 2s]
            [--quality standard|high|studio] [--encoder nvenc] [--native]
            [--cache dir [--jobs N] [--chunk frames] [--part 1/3 | --join]]
  batch     <variants.json> -o dir [--dry-run] [--cache dir] [--workers 1] [--native]
  check     [--strict] [--media] [--at frame|seconds]  Report problems, exit 1 on errors
  inspect   --at 2.5s [--native]                 List layers and bounds
  still     --at 42 -o frame.png [--native]      Export a single frame
  sheet     -o sheet.png [--count 9] [--native]  Make a contact sheet
  strip     --at 42 -o frames.png [--count 9] [--native] Draw consecutive frames
  motion    <video.mp4> [--loop]             Analyze changes in a finished video
  diff      <other-project>                  Compare two compositions
  compare   <other-project> [--at 12] [-o diff.png] [--threshold 8] [--strict]
  compile   -o scene.json                    Freeze a code project as JSON
  preview   [--port 4100]                    Start a loopback preview
  mcp       [--root dir]                     Serve local JSON tools on stdio
  skill     [--install .agents/skills]        Read or install the embedded skill
  native    List available local acceleration modules

Frames start at zero. CLI results and errors are JSON. Only open trusted code.`

function send(result: unknown) {
  process.stdout.write(JSON.stringify(result) + '\n')
}

function number(value: string | undefined) {
  if (value === undefined) return undefined
  if (!value.trim() || !Number.isFinite(Number(value))) throw new Error(`Invalid number "${value}"`)
  return Number(value)
}

async function save(dest: string, content: string | Buffer) {
  const dir = dirname(dest)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, '.vanta-' + randomUUID())
  try {
    await writeFile(temp, content, { flag: 'wx' })
    await rename(temp, dest)
  } finally {
    await rm(temp, { force: true })
  }
}

async function identity(path: string) {
  try {
    const { dev, ino } = await stat(path, { bigint: true })
    return dev + '/' + ino
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

let file: string | undefined
async function main() {
  const string = { type: 'string' } as const
  const flag = { type: 'boolean' } as const
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { ...flag, short: 'h' }, output: { ...string, short: 'o' },
      workers: string, crf: string, preset: string, mute: flag,
      cache: string, chunk: string, part: string, join: flag,
      strict: flag, loop: flag, at: string, count: string, port: string, root: string,
      'dry-run': flag, threshold: string, install: string,
      draft: flag, encoder: string, quality: string, jobs: string, native: flag,
      scale: string, height: string, fps: string, from: string, to: string, media: flag,
    },
  })
  const [command, input, second] = positionals
  if (values.help || !command || command === 'help') return console.log(help)
  const allowed: Record<string, string[]> = {
    render: ['output', 'workers', 'crf', 'preset', 'mute', 'cache', 'part', 'chunk', 'join', 'draft', 'encoder',
      'quality', 'jobs', 'scale', 'height', 'fps', 'from', 'to', 'native'],
    check: ['strict', 'at', 'media'], inspect: ['at', 'scale', 'height', 'native'], still: ['at', 'output', 'scale', 'height', 'native'],
    compile: ['output', 'scale', 'height', 'fps'],
    sheet: ['count', 'output', 'native'], strip: ['at', 'count', 'output', 'native'], diff: [], motion: ['loop'],
    mcp: ['root'], preview: ['port'], skill: ['install'], native: [],
    batch: ['output', 'cache', 'workers', 'dry-run', 'native'], compare: ['output', 'strict', 'threshold', 'at'],
  }
  if (!Object.hasOwn(allowed, command)) throw new Error(`Unknown command "${command}". Try vanta --help`)
  for (const name of Object.keys(values)) {
    if (!allowed[command].includes(name)) throw new Error(`Unexpected option --${name} for ${command}`)
  }
  if (command === 'native') {
    if (input) throw new Error('Use vanta native without a project')
    return send(nativeStatus())
  }
  if (values.native) enableNative()
  if (command === 'mcp') {
    if (input) throw new Error('Use --root to select the MCP project directory')
    const { serve } = await import('./mcp.js')
    return serve(resolve(values.root ?? '.'))
  }
  if (command === 'skill') {
    if (input) throw new Error('Use --install to select a skills directory')
    const source = fileURLToPath(new URL('../../skills/vanta/', import.meta.url))
    if (!values.install) return send({ source, instructions: await readFile(join(source, 'SKILL.md'), 'utf8') })
    const dest = resolve(values.install, 'vanta')
    await mkdir(dirname(dest), { recursive: true })
    await mkdir(dest) // Never merge into or overwrite a user's existing skill.
    for (const child of await readdir(source)) {
      await cp(join(source, child), join(dest, child), { recursive: true, force: false, errorOnExist: true })
    }
    return send({ installed: join(dest, 'SKILL.md') })
  }
  const pair = ['diff', 'batch', 'compare'].includes(command)
  if (!input || positionals.length !== (pair ? 3 : 2)) throw new Error('Check the project arguments with vanta --help')
  file = resolve(input)
  const base = dirname(file)

  if (command === 'preview') {
    const { startPreview } = await import('./preview.js')
    const server = await startPreview(file, number(values.port) ?? 4100)
    const address = server.address()
    if (address && typeof address === 'object') send({ url: 'http://127.0.0.1:' + address.port, file })
    return
  }

  if (command === 'motion') {
    const { motion } = await import('./motion.js')
    return send(await motion(file, values.loop))
  }
  const project = outputProject(await loadProject(file), {
    scale: number(values.scale), height: number(values.height), fps: number(values.fps), draft: values.draft,
  })
  async function output(extension: string) {
    if (!values.output || extname(values.output).toLowerCase() !== extension) {
      throw new Error(`Specify an output file with -o name${extension}`)
    }
    const dest = resolve(values.output)
    const assets = [...(project.fonts ?? []), ...(project.audio ?? [])].map(a => a.src)
    for (const { layer } of walk(project.layers)) if ('src' in layer) assets.push(layer.src)
    const existing = await identity(dest)
    for (const src of [input, ...assets.map(src => resolve(base, src))]) {
      if (!relative(src, dest) || (existing && existing === await identity(src))) {
        throw new Error('Output would overwrite an input')
      }
    }
    return dest
  }

  if (command === 'batch') {
    if (!values.output) throw new Error('Specify an output directory with -o')
    const { batch } = await import('./batch.js')
    const result = await batch(project, base, second, values.output, {
      cache: values.cache, workers: number(values.workers), dryRun: values['dry-run'],
    })
    return send(values.native ? { ...result, native: nativeStatus() } : result)
  }
  if (command === 'render') {
    const started = performance.now()
    const ext = extname(values.output ?? 'movie.mp4').toLowerCase()
    const encoder = values.encoder ?? 'x264'
    if (encoder !== 'nvenc' && encoder !== 'x264') throw new Error('Expected --encoder nvenc or x264')
    if (values.encoder && ext !== '.mp4') throw new Error('--encoder requires MP4 output')
    if (values.cache !== undefined && encoder !== 'x264') throw new Error('Cached renders require x264')
    const quality = values.quality ?? 'standard'
    if (quality !== 'standard' && quality !== 'high' && quality !== 'studio') throw new Error('Expected --quality standard, high or studio')
    const { duration, fps } = project
    const start = values.from == null ? 0 : parseFrame(values.from, fps, duration)
    const end = values.to == null ? duration : parseFrame(values.to, fps, duration + 1)
    if (end <= start) throw new Error('--to must be later than --from (exclusive end)')
    if (values.cache !== undefined && (start !== 0 || end !== duration)) throw new Error('Range exports cannot use the segment cache')
    if (!['.mp4', '.mov', '.webm'].includes(ext)) throw new Error('Expected .mp4, .webm or .mov output')
    if (values.cache !== undefined && ext !== '.mp4') throw new Error('Cached renders require MP4 output')
    const dest = values.part ? undefined : await output(ext)
    const options = { workers: number(values.workers), crf: number(values.crf), preset: values.preset, mute: values.mute }
    let segments
    if (values.cache !== undefined) {
      const { renderCached } = await import('./reuse.js')
      segments = await renderCached(project, base, dest ?? '', {
        ...options, cache: values.cache, quality, jobs: number(values.jobs), chunk: number(values.chunk), part: values.part, join: values.join,
      })
    } else {
      if (values.jobs !== undefined || values.chunk !== undefined || values.part !== undefined || values.join) throw new Error('Segment options require --cache')
      const { renderRange } = await import('./export.js')
      await renderRange(project, base, dest!, { ...options, encoder, quality, start, end })
    }
    return send({ output: dest, width: project.width, height: project.height, fps, frames: end - start, segments,
      ...(values.native && { native: nativeStatus() }),
      elapsedMs: Math.round(performance.now() - started) })
  }
  if (command === 'compile') {
    const dest = await output('.json')
    const { assets } = await import('./review.js')
    const copy = structuredClone(project)
    for (const { item } of assets(copy)) {
      item.src = relative(dirname(dest), resolve(base, item.src)).replaceAll('\\', '/')
    }
    await save(dest, JSON.stringify(copy, null, 2) + '\n')
    return send({ output: dest })
  }

  const { check, inspect, still, sheet, diff } = await import('./review.js')
  const at = values.at === undefined ? undefined : parseFrame(values.at, project.fps, project.duration)
  switch (command) {
    case 'check': {
      const report = await check(project, file, at)
      if (values.media) {
        const { probeProject } = await import('./probe.js')
        for (const issue of await probeProject(project, base)) {
          if (report.issues.some(item => item.code === issue.code && item.path === issue.path)) continue
          report.issues.push({ ...issue, file, path: issue.path ?? '' })
          if (issue.severity === 'error') report.errors++
          else report.warnings++
        }
      }
      send(report)
      if (report.errors || (values.strict && report.warnings)) process.exitCode = 1
      return
    }
    case 'inspect': {
      const result = await inspect(project, base, at ?? 0)
      return send(values.native ? { ...result, native: nativeStatus() } : result)
    }
    case 'diff': {
      file = resolve(second)
      return send(diff(project, await loadProject(file)))
    }
    case 'compare': {
      const heatmap = values.output ? await output('.png') : undefined
      file = resolve(second)
      const other = await loadProject(file)
      if (heatmap && await identity(heatmap) === await identity(file)) throw new Error('Output would overwrite an input')
      const { compare } = await import('./compare.js')
      const report = await compare(project, base, other, dirname(file), {
        frame: at, threshold: number(values.threshold), heatmap,
      })
      send(report)
      if (values.strict && report.changedFrames) process.exitCode = 1
      return
    }
    case 'sheet':
    case 'strip':
    case 'still': {
      const dest = await output('.png')
      const image = command === 'still' ? await still(project, base, at ?? 0)
        : await sheet(project, base, number(values.count), command === 'strip' ? at ?? 0 : undefined)
      await save(dest, image)
      return send({ output: dest, bytes: image.length, ...(values.native && { native: nativeStatus() }) })
    }
  }
}

main().catch(error => {
  const details = error instanceof ProjectError ? { path: error.path, line: error.line, column: error.column } : {}
  console.error(JSON.stringify({ error: error.message ?? String(error), file, ...details }))
  process.exitCode = 1
})
