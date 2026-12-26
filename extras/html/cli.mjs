#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { renderHtml } from './render.mjs'

const help = `vanta-html <local.html> -o clip.mp4 --frames N
  [--width 1280] [--height 720] [--fps 30] [--chromium /path/to/executable]

Runs trusted HTML and JavaScript in a fresh headless Chromium session.
Use --chromium, VANTA_CHROMIUM or the optional Playwright browser install.`

try {
  const string = { type: 'string' }
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      output: { type: 'string', short: 'o' },
      chromium: string, width: string, height: string, fps: string, frames: string,
    },
  })
  if (values.help) {
    console.log(help)
  } else {
    if (positionals.length !== 1 || !values.output || !values.frames) throw new Error(help)
    const numeric = value => value === undefined ? undefined : Number(value)
    const layer = await renderHtml({
      input: positionals[0], output: values.output, chromiumPath: values.chromium,
      width: numeric(values.width), height: numeric(values.height),
      fps: numeric(values.fps), frames: numeric(values.frames),
    })
    console.log(JSON.stringify(layer))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
