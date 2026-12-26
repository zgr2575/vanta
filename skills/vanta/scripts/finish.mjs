import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { findCli, loadJson, reviewApi } from './review.mjs'

const usage = 'node finish.mjs board.json scene.json --out <fresh dir> [--score score.json | --silent] [--height N] [--fps N] [--poster frame] [--encoder x264|nvenc] [--native]'
const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function helper(script, ...args) {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, script), ...args], {
    windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || script + ' failed')
  return JSON.parse(result.stdout)
}

// An edit late in production can change a shared component or a font in a
// section we already approved. Compare the saved samples on the design clock.
async function approved(api, board, file, scene, project) {
  const next = helper('sections.mjs', board, 'next')
  if (next.stage !== 'final-review') throw new Error('Review and accept section "' + next.section.id + '" before export')
  const { accepted } = read(board + '.progress.json')
  const last = read(accepted.at(-1).report)
  if (last.sceneHash !== digest(readFileSync(scene)) || resolve(last.scene) !== scene) {
    throw new Error('Use the frozen JSON from the final accepted section. Review any changes first.')
  }
  let samples = 0
  for (const [index, entry] of accepted.entries()) {
    const report = read(entry.report)
    const section = file.sections[index]
    if (report.section.id !== section.id || !report.frames.length) throw new Error('Missing review for ' + section.id)
    for (const frame of report.frames) {
      const expected = report.images.find(image => image.file === 'frame-' + frame + '.png')
      const actual = await api.still(project, dirname(scene), frame)
      if (!expected || digest(actual) !== expected.sha256) {
        throw new Error('Section "' + section.id + '" changed at frame ' + frame + '. Reopen the review before exporting.')
      }
      samples++
    }
  }
  return { sections: accepted.length, samples, revisitHook: next.revisitHook }
}

// Allow an effect to follow its section when an earlier shot changes length.
// Regular Vanta scores already use absolute frame numbers and need no mapping.
function loadScore(path, board) {
  const score = read(path)
  if (score.cues !== undefined && !Array.isArray(score.cues)) throw new Error('Expected an array of sound cues')
  const cues = (score.cues ?? []).map(({ section, ...cue }) => {
    if (section === undefined) return cue
    const shot = board.sections.find(s => s.id === section)
    if (!shot || !Number.isSafeInteger(cue.at) || cue.at < 0 || cue.at >= shot.end - shot.start) {
      throw new Error('Invalid local cue in section "' + section + '" at ' + cue.at)
    }
    return { ...cue, at: shot.start + cue.at }
  })
  return { normalize: true, ...score, cues }
}

async function main() {
  const string = { type: 'string' }, flag = { type: 'boolean' }
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: string, score: string, silent: flag, height: string, fps: string, encoder: string, poster: string, help: flag, native: flag,
  } })
  if (values.help) return console.log(usage)
  if (!values.out || positionals.length !== 2 || (values.score !== undefined && (!values.score || values.silent))) throw new Error(usage)
  const [board, scene] = positionals.map(path => resolve(path))
  if (extname(scene).toLowerCase() !== '.json') throw new Error('Compile the trusted source to JSON before review and export')
  const encoder = values.encoder ?? 'x264'
  if (!['x264', 'nvenc'].includes(encoder)) throw new Error('Choose x264 or nvenc')
  const cli = findCli()
  const api = await reviewApi(cli)
  if (!api) throw new Error('Install Vanta or build this checkout first')
  const file = read(board)
  if (file.sections?.length > 60) throw new Error('Use delivery boards with at most 60 sections')
  const project = await loadJson(api, scene)
  const output = api.outputProject(project, { fps: Number(values.fps ?? project.fps), height: Number(values.height ?? project.height) })
  const poster = Number(values.poster ?? 0)
  if (!Number.isSafeInteger(poster) || poster < 0 || poster >= project.duration) throw new Error('Choose a poster frame inside the board')
  const score = values.score && loadScore(values.score, file)
  if (!values.silent && !score && !project.audio?.length && !api.assets(project).some(({ item }) => item.type === 'video' && item.volume > 0)) {
    throw new Error('Provide --score, include project audio, or explicitly choose --silent')
  }
  const reviewed = await approved(api, board, file, scene, project)
  if (values.native) api.enableNative()
  const out = resolve(values.out)
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out)
  const movie = join(out, 'film.mp4')
  const picture = score ? join(out, 'picture.mp4') : movie
  await api.renderRange(output, dirname(scene), picture, { quality: 'high', encoder, mute: Boolean(score || values.silent) })
  if (score) {
    const { mixScore } = await import(pathToFileURL(join(dirname(cli), 'kit/index.js')))
    // Retiming the picture preserves wall time. Cue locations stay in board frames.
    await mixScore(project, dirname(resolve(values.score)), picture, movie, score)
    unlinkSync(picture)
  }
  const options = ['height', 'fps', 'poster'].flatMap(k => values[k] === undefined ? [] : ['--' + k, values[k]])
  if (values.silent) options.push('--silent')
  const delivery = helper('delivery.mjs', board, movie, '--out', join(out, 'review'), ...options)
  console.log(JSON.stringify({ stage: 'watch', movie, reviewed, ...delivery,
    ...(values.native && { native: api.nativeStatus() }) }))
}

try { await main() }
catch (error) {
  console.error(JSON.stringify({ error: error.message }))
  process.exitCode = 1
}
