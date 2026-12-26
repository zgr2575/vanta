import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const product = await import(pathToFileURL(resolve('skills/vanta/scripts/product.mjs')).href)

test('product collector rejects private targets and credentials before launch', async () => {
  for (const url of ['http://demo.example', 'https://localhost', 'https://10.0.0.1', 'https://[::1]',
    'https://user:pass@demo.example', 'https://demo.example/account', 'https://demo.example/?token=private']) {
    assert.throws(() => product.publicURL(url))
  }
  for (const address of ['127.0.0.1', '169.254.169.254', '10.0.0.5', '::1', '192.168.2.1', '172.31.2.1']) {
    await assert.rejects(product.addressFor('demo.example', async () => ({ address })), /Non-public/)
  }
})

test('offline product fixture captures real DOM and limits navigation', async t => {
  let chromium
  try { chromium = product.playwright().chromium } catch { return t.skip('optional playwright-core missing') }
  const browser = await product.browserPath() || chromium.executablePath()
  if (!existsSync(browser)) return t.skip('optional browser missing')
  const dir = await mkdtemp(join(tmpdir(), 'product-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const out = join(dir, 'refs')
  const calls: string[] = []
  const html = `<title>Studio</title><h1>Review edits</h1>
    <a href="/features">Details</a><a href="https://other.example/">Other</a>
    <img src="/workspace.svg" alt="Editor preview">
    <script>document.title = 'Changed'</script><iframe src="/other"></iframe>`
  await product.collect('https://demo.example/', { out, browser, selector: 'h1' }, async (url: URL) => {
    calls.push(url.href)
    return url.pathname === '/' ? { contentType: 'text/html', body: html } :
      { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200"/></svg>' }
  })
  const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'))
  assert.deepEqual(calls, ['https://demo.example/', 'https://demo.example/workspace.svg'])
  assert.equal(manifest.title, 'Studio')
  assert.deepEqual(manifest.excerpts, ['Review edits'])
  assert.deepEqual(manifest.links, [{ url: 'https://demo.example/features', label: 'Details' }])
  assert.equal(manifest.shots.length, 2)
  assert.equal((await readFile(join(out, 'page.png'))).readUInt32BE(16), 3200)
  assert.ok((await readFile(join(out, 'ui-2.png'))).readUInt32BE(16) >= 800)
})
