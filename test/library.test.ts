import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

async function fixture(t: TestContext, detached = true) {
  const dir = await mkdtemp(join(tmpdir(), 'kit search-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = detached ? join(dir, 'node_modules/@zgr2575/vanta') : dir
  const script = join(dir, detached ? '.agents/skills' : 'skills', 'vanta/scripts/library.mjs')
  await mkdir(dirname(script), { recursive: true })
  await copyFile(resolve('skills/vanta/scripts/library.mjs'), script)
  async function add(path: string, text: string) {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  function run(...args: string[]) {
    return spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', windowsHide: true })
  }
  function read(...args: string[]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  return { add, run, read }
}

test('detached skill finds installed declarations, option types and matching examples without loading the package', async t => {
  const { add, read, run } = await fixture(t)
  await add('dist/src/kit/ui.js', 'throw new Error("Never execute me")')
  await add('dist/src/kit/ui.d.ts', `interface Control { id: string }
export interface TapOptions extends Control {
    x: number;
    y?: number;
}
/** Move the pointer to a named control. */
export declare function tap(
    options: TapOptions
): Layer;
export declare const indicator: Layer;`)
  await add('dist/src/kit/camera.d.ts', 'export declare function trackPointer(): Layer;')
  await add('src/kit/ui.ts', 'export function unpublished() {}')
  await add('docs/kit/ui.md', [
    '# UI', '', 'Use `tap` for precise placement.', '',
    '```ts', "import { tap, indicator } from '@zgr2575/vanta/kit'", 'draw(indicator)', '```',
    '', '```ts tap-example', 'tap({ id: "send", x: 54 })', '```',
  ].join('\n'))
  assert.deepEqual(read().results.ui.map((item: { name: string }) => item.name), ['tap', 'indicator'])
  assert.equal(read('precise', '--category', 'ui').results.ui[0].name, 'tap')
  assert.equal(read('pointer').results.camera[0].name, 'trackPointer')
  assert.deepEqual(read('unknownword').results, {})
  const [item] = read('--show', 'TAP')
  assert.equal(item.import, "import { tap } from '@zgr2575/vanta/kit'")
  assert.equal(item.summary, 'Move the pointer to a named control.')
  assert.match(item.declaration, /\): Layer;/)
  assert.match(item.related[0], /y\?: number;/)
  assert.equal(item.related[1], 'interface Control { id: string }')
  assert.equal(item.example, 'tap({ id: "send", x: 54 })')
  assert.equal(item.exampleLine, 11)
  assert.match(read('--show', 'TapOptions')[0].import, /^import type/)
  assert.equal(run('--show', 'missing').status, 1)
  assert.equal(run('--category', '../ui').status, 1)
})

test('checkout fallback reads source signatures without function bodies or docs', async t => {
  const { add, read, run } = await fixture(t, false)
  assert.match(run().stderr, /No kit declarations/)
  await add('src/kit/turns.ts', `/**
 * Follow an edge across a cut.
 */
export function carry({ x }: Point,
  duration = 12,
): Layer {
  throw new Error('must be excluded')
}
export type Side = 'left' | 'right'`)
  const [item] = read('--show', 'carry')
  assert.equal(item.summary, 'Follow an edge across a cut.')
  assert.equal(item.declaration, 'export function carry({ x }: Point,\n  duration = 12,\n): Layer')
  assert.equal(item.docs, undefined)
  assert.equal(read('side').results.turns[0].kind, 'type')
})

test('timing and audio exports support arrow signatures and async declarations', async t => {
  const { add, read } = await fixture(t)
  await add('src/kit/timing.ts', 'export const pace = (duration: number) => duration / 2')
  await add('src/kit/audio.ts', 'export async function cue(file: string): Promise<void> { await save(file) }')
  assert.equal(read('--category', 'timing', '--show', 'pace')[0].declaration,
    'export const pace = (duration: number) => ...')
  assert.equal(read('--category', 'audio', '--show', 'cue')[0].declaration,
    'export async function cue(file: string): Promise<void>')
})
