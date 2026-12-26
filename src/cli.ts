#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loadProject, ProjectError, walk } from './load.js'
import { parseFrame } from './time.js'

const help = `vanta <command> <project.json | project.ts | project.tsx>

  render    -o movie.mp4 [--workers 1] [--crf 18] [--preset veryfast] [--mute]
            [--cache dir [--chunk frames] [--part 1/3 | --join]]
  check     [--strict] [--at frame|seconds]  Report problems, exit 1 on errors
  inspect   --at 2.5s                        List layers and bounds
  still     --at 42 -o frame.png             Export a single frame
  sheet     -o sheet.png [--count 9]         Make a contact sheet
  strip     --at 42 -o frames.png [--count 9] Draw consecutive frames
  motion    <video.mp4> [--loop]             Analyze changes in a finished video
  diff      <other-project>                  Compare two compositions
  compile   -o scene.json                    Freeze a code project as JSON
  preview   [--port 4100]                    Start a loopback preview
  mcp       [--root dir]                     Serve local JSON tools on stdio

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
    },
  })
  const [command, input, second] = positionals
  if (values.help || !command || command === 'help') return console.log(help)
  const allowed: Record<string, string[]> = {
    render: ['output', 'workers', 'crf', 'preset', 'mute', 'cache', 'part', 'chunk', 'join'],
    check: ['strict', 'at'], inspect: ['at'], still: ['at', 'output'], compile: ['output'],
    sheet: ['count', 'output'], strip: ['at', 'count', 'output'], diff: [], motion: ['loop'],
    mcp: ['root'], preview: ['port'],
  }
  if (!Object.hasOwn(allowed, command)) throw new Error(`Unknown command "${command}". Try vanta --help`)
  for (const name of Object.keys(values)) {
    if (!allowed[command].includes(name)) throw new Error(`Unexpected option --${name} for ${command}`)
  }
  if (command === 'mcp') {
    if (input) throw new Error('Use --root to select the MCP project directory')
    const { serve } = await import('./mcp.js')
    return serve(resolve(values.root ?? '.'))
  }
  if (!input || positionals.length !== (command === 'diff' ? 3 : 2)) throw new Error('Check the project arguments with vanta --help')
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
  const project = await loadProject(file)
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

  if (command === 'render') {
    const started = performance.now()
    const dest = values.part ? undefined : await output('.mp4')
    const options = { workers: number(values.workers), crf: number(values.crf), preset: values.preset, mute: values.mute }
    let segments
    if (values.cache !== undefined) {
      const { renderSegments } = await import('./segments.js')
      segments = await renderSegments(project, base, dest ?? '', {
        ...options, cache: values.cache, chunk: number(values.chunk), part: values.part, join: values.join,
      })
    } else {
      if (values.chunk !== undefined || values.part !== undefined || values.join) throw new Error('Segment options require --cache')
      const { renderRange } = await import('./export.js')
      await renderRange(project, base, dest!, options)
    }
    return send({ output: dest, frames: project.duration, segments, elapsedMs: Math.round(performance.now() - started) })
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
      send(report)
      if (report.errors || (values.strict && report.warnings)) process.exitCode = 1
      return
    }
    case 'inspect': return send(await inspect(project, base, at ?? 0))
    case 'diff': {
      file = resolve(second)
      return send(diff(project, await loadProject(file)))
    }
    case 'sheet':
    case 'strip':
    case 'still': {
      const dest = await output('.png')
      const image = command === 'still' ? await still(project, base, at ?? 0)
        : await sheet(project, base, number(values.count), command === 'strip' ? at ?? 0 : undefined)
      await save(dest, image)
      return send({ output: dest, bytes: image.length })
    }
  }
}

main().catch(error => {
  const details = error instanceof ProjectError ? { path: error.path, line: error.line, column: error.column } : {}
  console.error(JSON.stringify({ error: error.message ?? String(error), file, ...details }))
  process.exitCode = 1
})
