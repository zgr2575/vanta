import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { renderCached } from '../src/reuse.js'
import type { Project } from '../src/types.js'

async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'vanta reuse-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cache = join(dir, 'cache')
  const output = join(dir, 'movie.mp4')
  const project: Project = { width: 32, height: 32, fps: 10, duration: 8, layers: [] }
  return { dir, cache, output, project }
}

test('deliver a verified, independent movie without its chunks and repair damaged exports', async t => {
  const { dir, cache, output, project } = await workspace(t)
  const render = (file = output) => renderCached(project, dir, file, { cache, chunk: 4 })
  assert.deepEqual(await render(), { hits: 0, rendered: 2, total: 2, reused: false })
  const original = await readFile(output)
  const exports = join(cache, 'exports')
  const [name] = await readdir(exports)
  assert.match(name, /^[a-f0-9]{64}\.[a-f0-9]{64}\.mp4$/)
  await writeFile(output, 'overwritten')
  for (const file of await readdir(cache)) if (file.endsWith('.mp4')) await rm(join(cache, file))
  const copy = join(dir, 'new destination', 'other.mp4')
  assert.deepEqual(await render(copy), { hits: 2, rendered: 0, total: 2, reused: true })
  assert.deepEqual(await readFile(copy), original)
  assert.deepEqual(await readdir(cache), ['exports'])

  await writeFile(join(exports, name), 'corrupt')
  assert.deepEqual(await render(), { hits: 0, rendered: 2, total: 2, reused: false })
  assert.deepEqual(await readFile(output), original)
  assert.equal((await render()).reused, true)
  assert.equal((await renderCached(project, dir, '', { cache, chunk: 4, part: '1/2' })).reused, false)
  assert.equal((await renderCached(project, dir, output, { cache, chunk: 4, join: true })).reused, false)
})

test('invalidate final movies on media, timing, volume and encoding changes', async t => {
  const { dir, cache, output, project } = await workspace(t)
  const tone = (hz: number) => execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${hz}:d=1`, join(dir, 'tone.wav'),
  ])
  const image = (color: string) => writeFile(join(dir, 'pic.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`)
  await image('blue')
  tone(440)
  project.layers = [{ type: 'group', id: 'g', children: [{ type: 'image', id: 'p', src: 'pic.svg' }] }]
  project.audio = [{ src: 'tone.wav', volume: 1 }]
  const render = () => renderCached(project, dir, output, { cache })
  assert.equal((await render()).reused, false)
  assert.equal((await render()).reused, true)
  project.audio[0].volume = 0.5
  assert.deepEqual(await render(), { hits: 1, rendered: 0, total: 1, reused: false })
  tone(880)
  assert.equal((await render()).reused, false)
  await image('red')
  assert.equal((await render()).rendered, 1)
  project.duration = 6
  assert.equal((await render()).reused, false)
  assert.equal((await renderCached(project, dir, output, { cache, mute: true })).reused, false)
  assert.equal((await renderCached(project, dir, output, { cache, chunk: 3 })).reused, false)
  assert.equal((await renderCached(project, dir, output, { cache, crf: 25 })).reused, false)
  const before = await readFile(output)
  await rm(join(dir, 'pic.svg'))
  await assert.rejects(render(), /pic\.svg/)
  assert.deepEqual(await readFile(output), before)
})
