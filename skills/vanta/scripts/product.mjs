import { lookup } from 'node:dns/promises'
import { existsSync } from 'node:fs'
import { glob, mkdir, writeFile } from 'node:fs/promises'
import { get } from 'node:https'
import { createRequire } from 'node:module'
import { BlockList, isIP } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const denied = new BlockList()
for (const entry of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8',
  '169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24',
  '192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [address, bits] = entry.split('/')
  denied.addSubnet(address, Number(bits))
}

export function publicURL(value, asset = false) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !url.hostname.includes('.') || isIP(url.hostname) || url.hostname.startsWith('[') ||
      /\.(localhost|local|internal|lan|home|arpa)\.?$/i.test(url.hostname) ||
      (!asset && (url.search || url.hash || /\/(login|signin|sign-in|oauth|account|logout)(\/|$)/i.test(url.pathname)))) {
    throw new Error('Use a public HTTPS product page without credentials, ports, query or fragment')
  }
  return url
}

// Resolve once and connect to the checked address. TLS still verifies the original name.
export async function addressFor(host, resolve4 = lookup) {
  const { address } = await resolve4(host, { family: 4 })
  if (isIP(address) !== 4 || denied.check(address)) throw new Error('Non-public address')
  return address
}

async function readPublic(url) {
  const address = await addressFor(url.hostname)
  return new Promise((accept, reject) => {
    get(url, { agent: false, family: 4, lookup: (_, opts, done) => done(null, address, 4),
      signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Vanta public product reference collector' } },
    async response => {
      try {
        if (response.statusCode !== 200) throw new Error('Expected a direct public page or asset, HTTP ' + response.statusCode)
        const chunks = []
        let size = 0
        for await (const chunk of response) {
          if ((size += chunk.length) > 12 * 1024 * 1024) throw new Error('Resource too large')
          chunks.push(chunk)
        }
        accept({ contentType: response.headers['content-type'] || '', body: Buffer.concat(chunks) })
      } catch (error) { response.destroy(); reject(error) }
    }).on('error', reject)
  })
}

export function playwright() {
  const load = createRequire(import.meta.url)
  if (process.env.VANTA_PLAYWRIGHT) return load(resolve(process.env.VANTA_PLAYWRIGHT))
  for (const dir of [process.cwd(), root]) {
    for (const base of [dir, join(dir, 'extras/html')]) {
      try { return load(load.resolve('playwright-core', { paths: [base] })) }
      catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error }
    }
  }
  throw new Error('Optional playwright-core missing. See references/research.md')
}

export async function browserPath() {
  const candidates = ['/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
    if (base) candidates.push(join(base, 'Google/Chrome/Application/chrome.exe'), join(base, 'Microsoft/Edge/Application/msedge.exe'))
  }
  for (const path of candidates) if (existsSync(path)) return path
  for (const cwd of [root, process.cwd()]) {
    for await (const path of glob('bench/node_modules/.remotion/**/chrome-headless-shell{,.exe}', { cwd })) return resolve(cwd, path)
  }
}

function summarize() {
  const clean = value => value.replace(/\s+/g, ' ').trim().slice(0, 320)
  const excerpts = [...document.querySelectorAll('h1,h2,h3,p,figcaption')]
    .filter(el => el.getClientRects().length).map(el => clean(el.innerText)).filter(Boolean).slice(0, 24)
  const links = [...document.links].filter(a => a.origin === location.origin && a.pathname !== location.pathname)
    .map(a => ({ url: a.href, label: clean(a.innerText) })).filter(a => a.label).slice(0, 60)
  const assets = [...document.images].map((el, index) => {
    const { width, height } = el.getBoundingClientRect()
    return { index, url: el.currentSrc || el.src, alt: clean(el.alt), width, height, pixels: el.naturalWidth }
  }).filter(a => a.pixels && a.width >= 240 && a.height >= 120)
  return { title: clean(document.title), excerpts, links, assets }
}

export async function collect(value, options, fetchResource = readPublic) {
  const url = publicURL(value)
  const out = resolve(options.out)
  const { chromium } = playwright()
  const executablePath = options.browser || await browserPath()
  const document = await fetchResource(url)
  if (!/^text\/html\b/i.test(document.contentType)) throw new Error('Expected HTML')
  await mkdir(dirname(out), { recursive: true })
  await mkdir(out)
  const browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2,
      offline: true, javaScriptEnabled: false, acceptDownloads: false, serviceWorkers: 'block' })
    let blocked = 0, requests = 0, opened = false
    await context.route('**/*', async route => {
      const request = route.request()
      try {
        if (!opened && request.isNavigationRequest() && request.url() === url.href) {
          opened = true
          return await route.fulfill(document)
        }
        if (request.method() === 'GET' && ['stylesheet','image','font'].includes(request.resourceType()) && ++requests <= 100) {
          return await route.fulfill(await fetchResource(publicURL(request.url(), true)))
        }
      } catch { /* Missing or blocked static asset. */ }
      blocked++
      await route.abort().catch(() => {})
    })
    const page = await context.newPage()
    await page.goto(url.href, { timeout: 45000 })
    await page.evaluate(() => document.fonts.ready.then(() => true))
    const data = await page.evaluate(summarize)
    const valid = (entry, asset) => {
      try { publicURL(entry.url, asset); return true } catch { return false }
    }
    data.links = data.links.filter(a => valid(a, false))
    const rank = a => /screen|dashboard|workspace|editor|interface|preview/i.test(a.alt + a.url) ? 1 : 0
    data.assets = data.assets.filter(a => valid(a, true)).sort((a,b) => rank(b) - rank(a) || b.width - a.width).slice(0, 20)
    for (const asset of data.assets) asset.url = asset.url.split(/[?#]/)[0]
    const shots = []
    const image = { animations: 'disabled', timeout: 8000 }
    await page.screenshot({ ...image, path: join(out, 'page.png') })
    async function capture(locator, source) {
      const box = await locator.boundingBox({ timeout: 3000 })
      if (!box || box.width > 2600 || box.height > 1800) return
      const file = 'ui-' + (shots.length + 1) + '.png'
      await locator.screenshot({ ...image, path: join(out, file) })
      shots.push({ file, source })
    }
    if (options.selector) await capture(page.locator('css=' + options.selector).first(), options.selector)
    for (const asset of data.assets.slice(0, 3)) {
      await capture(page.locator('img').nth(asset.index), asset.url).catch(() => { blocked++ })
    }
    const manifest = { name: options.name, url: url.href, capturedAt: new Date().toISOString(),
      ...data, page: 'page.png', shots, blocked }
    await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
    return manifest
  } finally { await browser.close() }
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true,
      options: Object.fromEntries(['out','name','browser','selector'].map(key => [key, { type: 'string' }])) })
    if (!values.out || positionals.length !== 1) throw new Error('Usage: product.mjs https://product.example --out new-directory [--name Product] [--browser path] [--selector CSS]')
    const result = await collect(positionals[0], values)
    console.log(JSON.stringify({ out: values.out, shots: result.shots.length, blocked: result.blocked }))
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
