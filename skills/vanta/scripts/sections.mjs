import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { findCli, loadJson, reviewApi, writeOutput } from './review.mjs'

const usage = 'node sections.mjs board.json next | review scene.json --out dir [--play] [--cli file] | accept report.json --note "what you checked" [--hook-note "what earns attention"]'
const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const text = value => typeof value === 'string' && value.trim().length > 0
const positive = value => Number.isSafeInteger(value) && value > 0

function validate(board) {
  if (!positive(board?.width) || !positive(board.height) || board.width > 16384 || board.height > 16384 ||
      !Number.isFinite(board.fps) || board.fps <= 0 || board.fps > 240 ||
      !positive(board.duration) || board.duration > 2147483647 || !Array.isArray(board.sections) || !board.sections.length) {
    throw new Error('Expected width, height, fps, duration and a nonempty sections array')
  }
  const ids = new Set()
  let start = 0
  for (const section of board.sections) {
    for (const key of ['id', 'focus', 'action', 'result', 'transition']) {
      if (!text(section?.[key])) throw new Error(`Missing ${key} in section ${ids.size + 1}`)
    }
    if (ids.has(section.id.trim())) throw new Error(`Duplicate section id "${section.id}"`)
    ids.add(section.id.trim())
    const crops = section.intendedCrops
    if (crops !== undefined && (!Array.isArray(crops) || !crops.every(text) || new Set(crops).size !== crops.length)) {
      throw new Error(`${section.id}: intendedCrops must be a list of unique layer ids`)
    }
    if (section.start !== start || !positive(section.end) || section.end <= start || section.end > board.duration) {
      throw new Error(`${section.id} must start at ${start} and end by ${board.duration} with at least one frame`)
    }
    const inside = n => Number.isSafeInteger(n) && n >= start && n < section.end
    if (section.representativeFrame !== undefined && !inside(section.representativeFrame)) {
      throw new Error(`${section.id}: representativeFrame must be an integer in ${start}..${section.end - 1}`)
    }
    const beats = section.beats
    if (beats !== undefined && (!Array.isArray(beats) || beats.length > 5 ||
        !beats.every(inside) || new Set(beats).size !== beats.length)) {
      throw new Error(`${section.id}: beats must be up to five unique integer frames in ${start}..${section.end - 1}`)
    }
    start = section.end
  }
  if (start !== board.duration) throw new Error('Sections must cover the entire duration')
  if (board.hook !== undefined) {
    const hook = board.hook
    if (!text(hook?.audience ?? board.campaign?.audience)) throw new Error('Missing hook.audience')
    for (const field of ['firstFrame', 'stakes', 'question', 'payoff']) {
      if (!text(hook?.[field])) throw new Error(`Missing hook.${field}`)
    }
    if (!board.sections.some(section => section.id === hook.payoff)) throw new Error('hook.payoff must name a section')
  }
  if (board.campaign !== undefined) {
    const c = board.campaign
    for (const field of ['product', 'audience', 'promise', 'source', 'action', 'proof', 'cta', 'sound']) {
      if (!text(c?.[field])) throw new Error(`Missing campaign.${field}`)
    }
    if (!board.sections.some(section => section.id === c.proof)) throw new Error('campaign.proof must name a section')
    if (text(c.capture) === text(c.reconstruction)) throw new Error('Include either a campaign.capture file or a reason for a reconstruction')
    if (c.rebuild !== undefined) {
      if (!text(c.reconstruction) || c.capture !== undefined) throw new Error('campaign.rebuild requires campaign.reconstruction without campaign.capture')
      const { reference, layers } = c.rebuild ?? {}
      if (!text(reference) || isAbsolute(reference)) throw new Error('campaign.rebuild.reference must be a board-relative file')
      if (!Array.isArray(layers) || !layers.length || !layers.every(text) || new Set(layers).size !== layers.length) {
        throw new Error('campaign.rebuild.layers must list unique editable layer ids')
      }
    }
  }
}

// Review only the opening that exists so far. A quick cut must not bring
// unbuilt frames from the next section into the first review.
function opening(board) {
  const end = Math.min(board.sections[0].end, Math.ceil(3 * board.fps))
  const samples = [0, Math.round(board.fps / 2), Math.round(1.5 * board.fps), end - 1]
  return {
    end, frames: [...new Set(samples.map(n => Math.min(n, end - 1)))],
    audience: board.hook?.audience ?? board.campaign.audience,
    payoff: board.hook?.payoff ?? board.campaign.proof,
  }
}

function openingSheet(video, image, frames) {
  const select = frames.map(n => `eq(n,${n})`).join('+')
  const grid = frames.length === 4 ? '2x2' : frames.length + 'x1'
  const vf = [`select='${select}'`, 'scale=480:270:force_original_aspect_ratio=decrease',
    'pad=480:270:(ow-iw)/2:(oh-ih)', `tile=${grid}:nb_frames=${frames.length}:padding=4`].join(',')
  const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', video,
    '-vf', vf, '-frames:v', '1', image], { encoding: 'utf8', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Opening sheet failed: ${result.stderr.trim()}`)
}

function samples({ start, end, representativeFrame, beats = [] }, previous) {
  const middle = Math.floor((start + end) / 2)
  const centers = [...new Set([middle, representativeFrame ?? middle, ...beats])].sort((a, b) => a - b)
  const frames = [...new Set([start, ...centers, end - 1])]
  const strips = []
  function strip(first, stop) {
    const count = stop - first
    if (!strips.some(s => s.start === first && s.count === count)) strips.push({ start: first, count })
  }
  if (previous) strip(Math.max(previous.start, start - 3), Math.min(end, start + 4))
  for (const frame of centers) strip(Math.max(start, frame - 3), Math.min(end, frame + 4))
  strip(Math.max(start, end - 7), end)
  return { frames, strips }
}

// Inspection accounts for parent timing, opacity, transforms and clipping.
// An intentional crop can excuse a warning, but cannot stand in for proof.
function visibleLayers({ layers, issues, width, height }) {
  const clipped = new Set(issues.filter(issue => issue.code === 'offscreen').map(issue => issue.id))
  return new Map(layers.filter(layer => !clipped.has(layer.id) && layer.opacity > 0 &&
    layer.width > 0 && layer.height > 0 && layer.x < width && layer.y < height &&
    layer.x + layer.width > 0 && layer.y + layer.height > 0).map(layer => [layer.id, layer]))
}

function checkProof(view, proof, capture, project, base) {
  const visible = visibleLayers(view)
  if (capture) {
    function find(layers) {
      for (const item of layers) {
        if ((item.type === 'image' || item.type === 'video') &&
            visible.has(item.id) && resolve(base, item.src) === capture) return item.id
        if (item.type === 'group') {
          const id = find(item.children)
          if (id) return id
        }
      }
    }
    proof.layer = find(project.layers)
    if (!proof.layer) throw new Error(`The planned product capture is missing at proof frame ${view.frame} or outside the visible area`)
  }
  for (const id of proof.rebuild?.layers ?? []) {
    const layer = visible.get(id)
    if (!layer || !['rect', 'ellipse', 'path', 'mesh', 'text'].includes(layer.type) ||
        (layer.type === 'text' && !text(layer.text))) {
      throw new Error(`Expected a visible editable layer "${id}" at proof frame ${view.frame}`)
    }
  }
}

async function draw(cli, api, scene, out, report, input, capture) {
  const project = api ? await loadJson(api, scene) : input
  const base = dirname(scene)
  function run(command, frame, ...args) {
    const at = frame === undefined ? [] : ['--at', String(frame)]
    const result = spawnSync(process.execPath, [cli, command, scene, ...at, ...args], {
      encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`${command} at ${frame} failed: ${result.stderr.trim() || result.stdout.trim() || result.status}`)
    return JSON.parse(result.stdout)
  }
  async function image(frame, file, count) {
    const path = join(out, file)
    if (api) {
      const png = count === undefined ? await api.still(project, base, frame) : await api.sheet(project, base, count, frame)
      writeOutput(api, project, scene, path, png)
    } else if (count === undefined) run('still', frame, '-o', path)
    else run('strip', frame, '-o', path, '--count', String(count))
    const bytes = readFileSync(path)
    if (bytes.length < 32 || bytes.readUInt32BE() !== 0x89504e47) throw new Error(`Invalid PNG: ${file}`)
    report.images.push({ file, sha256: createHash('sha256').update(bytes).digest('hex') })
  }
  if (report.proof && (capture || report.proof.rebuild)) {
    const { at } = report.proof
    const view = api ? await api.inspect(project, base, at) : run('inspect', at)
    checkProof(view, report.proof, capture, project, base)
  }
  for (const frame of report.frames) {
    const crops = report.section.intendedCrops ?? []
    const check = api ? await api.check(project, scene, frame) : run('check', frame, ...(crops.length ? [] : ['--strict']))
    // Allow only declared camera crops. A label that does not fit its own box still fails.
    const intended = check.issues.filter(issue => issue.severity === 'warning' && crops.includes(issue.id) &&
      (issue.code === 'offscreen' || (issue.code === 'text-overflow' && issue.message === 'Text extends past the frame or a clipping group')))
    if (check.framesChecked !== 1 || check.errors !== 0 || check.warnings !== intended.length) {
      throw new Error(`Failed check at ${frame}: ${JSON.stringify(check)}`)
    }
    report.checks.push({ frame, ...check })
    await image(frame, `frame-${frame}.png`)
  }
  for (const { start, count } of report.strips) {
    await image(start, `strip-${start}-${count}.png`, count)
  }
  async function preview(video, start, end) {
    if (api?.renderRange && api.draft) {
      await api.renderRange(api.draft(project), base, video, { start, end, mute: true })
    } else {
      run('render', undefined, '--draft', '--mute', '--from', String(start), '--to', String(end), '-o', video)
    }
  }
  if (report.hook) {
    const { end, frames } = report.hook
    const video = join(out, 'opening.mp4')
    const sheet = join(out, 'opening.png')
    await preview(video, 0, end)
    openingSheet(video, sheet, frames)
    report.hook.files = ['opening.mp4', 'opening.png'].map(file => ({ file, sha256: hash(join(out, file)) }))
  }
  if (report.play) {
    const { start, end, file } = report.play
    const video = join(out, file)
    if (start === 0 && report.hook?.end === end) {
      copyFileSync(join(out, 'opening.mp4'), video, constants.COPYFILE_EXCL)
    } else {
      await preview(video, start, end)
    }
    report.play.sha256 = hash(video)
  }
}

async function main() {
  const string = { type: 'string' }
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { out: string, cli: string, note: string, 'hook-note': string, play: { type: 'boolean' } } })
  const [file, command, input] = positionals
  const allowed = new Map([['next', []], ['review', ['out', 'cli', 'play']], ['accept', ['note', 'hook-note']]])
  if (!allowed.has(command) || positionals.length !== (command === 'next' ? 2 : 3) ||
      Object.keys(values).some(key => !allowed.get(command).includes(key))) throw new Error(usage)

  const board = read(file)
  validate(board)
  const progress = resolve(file) + '.progress.json'
  const campaign = board.campaign
  const reviewHook = !!(board.hook || campaign)
  const capture = campaign?.capture && resolve(dirname(file), campaign.capture)
  const reference = campaign?.rebuild && resolve(dirname(file), campaign.rebuild.reference)
  const evidence = reference || capture
  const digest = evidence && hash(evidence)
  const boardHash = evidence ? hash(file) + ':' + digest : hash(file)
  const state = existsSync(progress) ? read(progress) : { boardHash, accepted: [] }
  if (state.boardHash !== boardHash) throw new Error('Storyboard changed. Archive the progress file and review the revised board from the start.')
  if (!Array.isArray(state.accepted) || state.accepted.some((entry, i) =>
    entry?.id !== board.sections[i]?.id || !text(entry?.note) || !text(entry.report) || hash(entry.report) !== entry.digest)) {
    throw new Error('Invalid progress or changed review evidence')
  }
  if (reviewHook && state.accepted.length && !text(state.accepted[0].hookNote)) {
    throw new Error('Missing opening review. Archive the progress file and review the hook first.')
  }
  function update() {
    const temp = progress + '.' + randomUUID()
    save(temp, state)
    renameSync(temp, progress)
  }
  function next() {
    const accepted = state.accepted.length
    const section = board.sections[accepted]
    const hook = reviewHook ? opening(board) : undefined
    const hookNote = state.accepted[0]?.hookNote
    return { stage: section ? 'section' : 'final-review', accepted, total: board.sections.length, section,
      ...(hook && !accepted && { hook }),
      ...(hookNote && (!section || section.id === hook?.payoff) && { revisitHook: hookNote }) }
  }
  if (command === 'next') return next()
  const { section, accepted } = next()
  if (!section) throw new Error('All sections accepted. Review the complete film now.')

  if (command === 'accept') {
    if (!text(values.note)) throw new Error('Supply --note with what you checked')
    const report = resolve(input)
    if (state.pending?.report !== report || state.pending.digest !== hash(report)) throw new Error('Expected the latest successful report for the active section')
    const data = read(report)
    if (data.error || data.section.id !== section.id || data.boardHash !== boardHash || data.sceneHash !== hash(data.scene)) {
      throw new Error('Scene or section changed. Review it again.')
    }
    let hookNote
    if (reviewHook && !accepted) {
      if (!data.hook?.files?.length) throw new Error('Generate a fresh review with a muted opening preview')
      hookNote = values['hook-note']?.trim()
      if (!hookNote || hookNote === values.note.trim()) {
        throw new Error('Watch opening.mp4 and supply a separate --hook-note about the visible stakes and reason to keep watching')
      }
    } else if (values['hook-note'] !== undefined) throw new Error('--hook-note applies only to the opening review')
    for (const item of [...data.images, ...(data.hook?.files ?? []), ...(data.play ? [data.play] : [])]) {
      if (hash(join(dirname(report), item.file)) !== item.sha256) throw new Error(`Changed evidence: ${item.file}`)
    }
    state.accepted.push({ id: section.id, ...state.pending, note: values.note.trim(), hookNote })
    delete state.pending
    update()
    return next()
  }

  if (!text(values.out) || extname(input) !== '.json') throw new Error(usage)
  const cli = findCli(values.cli)
  const scene = resolve(input)
  const project = read(scene)
  for (const key of ['width', 'height', 'fps', 'duration']) {
    if (project[key] !== board[key]) throw new Error(`Scene ${key} must match the storyboard`)
  }
  let proof
  if (campaign?.proof === section.id) {
    const at = section.representativeFrame ?? Math.floor((section.start + section.end) / 2)
    proof = { at, source: campaign.source, action: campaign.action, reconstruction: campaign.reconstruction }
    if (reference) proof.rebuild = { ...campaign.rebuild, sha256: digest }
  }
  const out = resolve(values.out)
  mkdirSync(dirname(out), { recursive: true })
  mkdirSync(out)
  const report = join(out, 'report.json')
  const previous = board.sections[accepted - 1]
  const data = { boardHash, section, scene, proof, sceneHash: hash(scene), ...samples(section, previous), checks: [], images: [] }
  if (reviewHook && !accepted) data.hook = opening(board)
  if (values.play) {
    const start = Math.max(previous?.start ?? 0, section.start - Math.floor(board.fps / 2))
    data.play = { file: 'play.mp4', start, end: section.end }
  }
  delete state.pending
  try {
    const api = await reviewApi(cli, values.cli)
    await draw(cli, api, scene, out, data, project, capture)
    if (hash(scene) !== data.sceneHash) throw new Error('Scene changed during review')
  } catch (error) {
    data.error = error.message
    save(report, data)
    update()
    throw new Error(`${error.message} See ${report}`)
  }
  save(report, data)
  state.pending = { report, digest: hash(report) }
  update()
  return { stage: 'inspect', report, section, images: data.images.map(image => image.file), hook: data.hook, play: data.play }
}

try {
  console.log(JSON.stringify(await main()))
} catch (error) {
  console.error(JSON.stringify({ error: error.message }))
  process.exitCode = 1
}
