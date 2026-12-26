import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))
const scene = {
  width: 160, height: 90, fps: 10, duration: 10,
  layers: [{ type: 'rect', id: 'bar', width: 10, height: 30, x: { keyframes: [[0, 0], [9, 180]] }, fill: 'red' }],
}

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta-cli-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'in.json'), JSON.stringify(scene, null, 2))
  return dir
}

function run(cwd: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })
  return { status, data: JSON.parse(stdout || stderr) }
}

test('check reports the first offending frame and JSON line, strict sets the exit code', async t => {
  const dir = await workspace(t)
  const { status, data } = run(dir, 'check', 'in.json', '--strict')
  assert.equal(status, 1)
  assert.equal(data.warnings, 1)
  assert.equal(data.issues[0].code, 'offscreen')
  assert.equal(data.issues[0].frame, 8)
  assert.equal(data.issues[0].line, 7)
  assert.equal(run(dir, 'check', 'in.json', '--strict', '--at', '0.5s').status, 0)
  assert.equal(run(dir, 'inspect', 'in.json', '--at', '0.5s').data.layers[0].x, 100)
  assert.equal(run(dir, 'render', 'in.json', '--at', '1').status, 1)
})

test('compilation keeps assets relative and refuses aliases of source files', async t => {
  const dir = await workspace(t)
  const source = join(dir, 'in.json')
  const data = JSON.stringify({ ...scene, audio: [{ src: 'voice.wav' }] })
  await writeFile(source, data)
  await link(source, join(dir, 'alias.json'))
  assert.match(run(dir, 'compile', 'in.json', '-o', 'alias.json').data.error, /overwrite/)
  if (process.platform === 'win32') assert.equal(run(dir, 'compile', 'in.json', '-o', 'IN.json').status, 1)
  assert.equal(await readFile(source, 'utf8'), data)
  assert.equal(run(dir, 'compile', 'in.json', '-o', 'sub/export.json').status, 0)
  const emitted = JSON.parse(await readFile(join(dir, 'sub/export.json'), 'utf8'))
  assert.equal(emitted.audio[0].src, '../voice.wav')
  assert.deepEqual(run(dir, 'diff', 'in.json', 'sub/export.json').data.project, ['audio'])
})

test('the bundled skill installs with its helpers and cannot overwrite a local edit', async t => {
  const dir = await workspace(t)
  const command = () => run(dir, 'skill', '--install', '.agents/skills')
  const installed = command().data.installed
  const folder = join(dir, '.agents/skills/vanta')
  assert.equal(installed, join(folder, 'SKILL.md'))
  assert.equal(await readFile(installed, 'utf8'), run(dir, 'skill').data.instructions)
  for (const script of ['sections.mjs', 'review.mjs']) {
    assert.ok((await readFile(join(folder, 'scripts', script))).length > 0)
  }
  await writeFile(installed, 'local edit')
  assert.equal(command().status, 1)
  assert.equal(await readFile(installed, 'utf8'), 'local edit')
})

test('CLI checks visual changes and reports batch intervals before rendering', async t => {
  const dir = await workspace(t)
  await writeFile(join(dir, 'after.json'), JSON.stringify({ ...scene, background: 'red' }))
  const { status, data } = run(dir, 'compare', 'in.json', 'after.json', '--strict', '-o', 'diff.png')
  assert.equal(status, 1)
  assert.equal(data.changedFrames, scene.duration)
  assert.equal((await readFile(join(dir, 'diff.png'))).subarray(1, 4).toString(), 'PNG')
  const variants = [{ name: 'day', overrides: { bar: { fill: 'green' } } }]
  await writeFile(join(dir, 'variants.json'), JSON.stringify(variants))
  const plan = run(dir, 'batch', 'in.json', 'variants.json', '-o', 'jobs', '--dry-run')
  assert.equal(plan.status, 0)
  assert.deepEqual(plan.data.variants[0].intervals, [{ start: 0, end: 10 }])
})

test('draft output preserves the timeline and honors encoder and cache limits', async t => {
  const dir = await workspace(t)
  const render = (...args: string[]) => run(dir, 'render', 'in.json', '-o', 'test.mp4', ...args)
  const first = render('--draft', '--cache', 'cache')
  assert.equal(first.status, 0)
  assert.equal(first.data.width, 80)
  assert.equal(first.data.height, 46)
  assert.equal(first.data.frames, scene.duration)
  assert.equal(render('--draft', '--cache', 'cache').data.segments.reused, true)
  assert.equal(render('--encoder', 'nvenc', '--cache', 'cache').status, 1)
  assert.equal(render('--encoder', 'invalid').status, 1)
})

test('stdio serves JSON and PNG tools within a local JSON-only root', async t => {
  const dir = await workspace(t)
  await writeFile(join(dir, 'script.ts'), 'throw Error("should never run")')
  await writeFile(join(dir, 'escape.json'), JSON.stringify({ ...scene, audio: [{ src: '../voice.wav' }] }))
  const call = (name: string, file = 'in.json') => ({ method: 'tools/call', params: { name, arguments: { file } } })
  const requests = [
    { method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { method: 'tools/list' }, call('inspect'), call('still'), call('sheet'), call('strip'),
    call('check', '../outside.json'), call('check', 'script.ts'), call('check', 'escape.json'),
  ]
  const input = requests.map((r, i) => JSON.stringify({ jsonrpc: '2.0', id: i === 1 ? undefined : i, ...r })).join('\n')
  const result = spawnSync(process.execPath, [cli, 'mcp', '--root', dir], { input, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const replies = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies.map(r => r.id), [0, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(replies[0].result.protocolVersion, '2025-06-18')
  assert.equal(replies[1].result.tools.length, 6)
  assert.equal(JSON.parse(replies[2].result.content[0].text).layers[0].id, 'bar')
  for (const r of replies.slice(3, 6)) assert.match(r.result.content[0].data, /^iVBORw0KGgo/)
  for (const r of replies.slice(6)) assert.equal(r.result.isError, true)
  assert.match(replies[7].result.content[0].text, /JSON only/)
})
