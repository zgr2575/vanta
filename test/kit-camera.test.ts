import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare } from '../src/draw.js'
import { flyThrough, followSubject, frameScreenshot, lookAt, multiplane, travelCamera } from '../src/kit/camera.js'
import { validateProject } from '../src/load.js'
import { focusCamera, toScreen } from '../src/motion-design.js'
import { sample } from '../src/time.js'
import type { Layer, Project } from '../src/types.js'

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`)
const viewport = { width: 320, height: 180 }
const dot = (id: string, x: number, y: number, fill: string, size = 20): Layer =>
  ({ id, type: 'rect', x: x - size / 2, y: y - size / 2, width: size, height: size, fill })

async function pixels(layers: Layer[], duration: number, points: [frame: number, x: number, y: number][]) {
  const project: Project = { ...viewport, fps: 30, duration, background: '#000', layers }
  const data: unknown = JSON.parse(JSON.stringify(project))
  assert.deepEqual(data, project)
  validateProject(data)
  const renderer = await prepare(data, '.')
  return points.map(([frame, x, y]) => {
    const { canvas, issues } = renderer.draw(frame, undefined, true)
    assert.deepEqual(issues.filter(issue => issue.severity === 'error'), [])
    return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)]
  })
}

test('travelCamera centers stops and pushes by equal ratios', async () => {
  const camera = travelCamera({ viewport, frames: 101, stops: [
    { at: 0, x: 160, y: 90, zoom: 1 }, { at: 100, x: 300, y: 40, zoom: 16 },
  ] })
  near(sample(camera.scale, 50), 4)
  near(sample(camera.scale, 25) * sample(camera.scale, 75), 16)
  const end = toScreen(camera, { x: 300, y: 40 }, 100)
  near(end.x, 160)
  near(end.y, 90)
  // The destination only ever gets closer to the middle, even at 16x.
  let last = Infinity
  for (let f = 0; f <= 100; f++) {
    const p = toScreen(camera, { x: 300, y: 40 }, f)
    const distance = Math.hypot(p.x - 160, p.y - 90)
    assert.ok(distance <= last + 1e-6, `frame ${f} moved away`)
    last = distance
  }
  const [middle] = await pixels([{ id: 'cam', type: 'group', ...camera, children: [dot('target', 300, 40, '#f00')] }], 101, [[100, 160, 90]])
  assert.deepEqual(middle, [255, 0, 0])
})

test('travel keeps its speed through a stop and rests on a hold', () => {
  const run = (hold: number) => travelCamera({ viewport, frames: 121, stops: [
    { at: 0, x: 0, y: 90, zoom: 1 }, { at: 40, x: 200, y: 90, zoom: 2, hold }, { at: 120, x: 500, y: 90, zoom: 3 },
  ] })
  const through = run(0)
  const speeds = (f: number) => sample(through.scale, f + 1) - sample(through.scale, f)
  assert.ok(speeds(39) > 0.005 && speeds(40) > 0.005)
  near(speeds(39), speeds(40), 0.002)
  const center = (f: number) => 160 - sample(through.x, f) / sample(through.scale, f)
  assert.ok(center(40) - center(39) > 1)
  near(center(40) - center(39), center(41) - center(40), 0.4)
  for (let f = 1; f <= 120; f++) assert.ok(center(f) >= center(f - 1) - 1e-6)
  const held = run(30)
  for (const track of [held.x, held.scale]) assert.equal(sample(track, 40), sample(track, 70))
})

test('drift starts at zero, stays bounded and loops', () => {
  const camera = travelCamera({ viewport, frames: 121, drift: { x: 5, y: 3, zoom: 0.02, period: 120 },
    stops: [{ at: 0, x: 160, y: 90, zoom: 1 }] })
  for (const f of [0, 120]) {
    near(sample(camera.x, f), 0)
    near(sample(camera.scale, f), 1)
  }
  near(sample(camera.x, 30), 5)
  near(sample(camera.scale, 60), 1.02)
  for (let f = 0; f < 121; f++) assert.ok(Math.abs(sample(camera.y, f)) <= 3 + 1e-9)
})

test('flyThrough rests on each panel and pulls back between them', async () => {
  const colors = ['#f00', '#0f0', '#00f']
  const flight = flyThrough({ id: 'flow', viewport, dwell: 20, travel: 30, stagger: 40, panels: colors.map((fill, i) => ({
    id: `step-${i}`, width: 240, height: 140, children: [{ id: `fill-${i}`, type: 'rect' as const, fill }],
  })) })
  assert.deepEqual(flight.arrivals, [0, 50, 100])
  assert.equal(flight.duration, 120)
  const { scale } = flight.camera
  assert.equal(sample(scale, 50), sample(scale, 70))
  near(sample(scale, 35) / sample(scale, 20), 0.6)
  const seen = await pixels([flight.layer], flight.duration, [[10, 160, 90], [60, 160, 90], [119, 160, 90], [35, 160, 90]])
  assert.deepEqual(seen.slice(0, 3), [[255, 0, 0], [0, 255, 0], [0, 0, 255]])
  assert.deepEqual(seen[3], [124, 140, 255], 'the route crosses the gap')
})

test('level panels still draw their route', async () => {
  const flight = flyThrough({ id: 'flow', viewport, dwell: 20, travel: 30, panels: [0, 1].map(i => ({
    id: `p${i}`, width: 240, height: 140, children: [],
  })) })
  assert.deepEqual(await pixels([flight.layer], flight.duration, [[35, 160, 90]]), [[124, 140, 255]])
})

test('followSubject redirects without snapping, then finds the subject again', () => {
  const subject = { x: { keyframes: [[0, 160], [150, 1360]] as [number, number][] }, y: 90 }
  const options = { viewport, fps: 30, frames: 240, subject, zoom: 1.5, settle: 0.6 }
  const camera = followSubject({ ...options, interrupts: [{ at: 60, frames: 40, x: 500, y: 300, zoom: 2.5 }] })
  const plain = followSubject(options)
  assert.equal(sample(camera.x, 59), sample(plain.x, 59))
  // The return jumps the target 460 scene pixels. No frame may absorb much of it.
  const center = (f: number) => 160 - sample(camera.x, f) / sample(camera.scale, f)
  const step = (f: number) => center(f + 1) - center(f)
  for (let f = 1; f < 239; f++) assert.ok(Math.abs(step(f) - step(f - 1)) < 460 * 0.06, `snap at frame ${f}`)
  const away = toScreen(camera, { x: 500, y: 300 }, 99)
  assert.ok(Math.hypot(away.x - 160, away.y - 90) < 8)
  const back = toScreen(camera, { x: 1360, y: 90 }, 239)
  near(back.x, 160, 0.1)
  near(back.y, 90, 0.1)
  near(sample(camera.scale, 239), 1.5, 1e-3)
  const lag = (track: typeof plain) => Math.abs(toScreen(track, { x: sample(subject.x, 100), y: 90 }, 100).x - 160)
  assert.ok(lag(followSubject({ ...options, lead: 0.24 })) < lag(plain) / 5)
})

test('multiplane orders planes and separates them by depth', async () => {
  const camera = focusCamera({ viewport, regions: { box: { x: 200, y: 60, width: 80, height: 45 } },
    keepInside: false, moves: [{ at: 0, frames: 30, to: 'box' }] })
  const scene = multiplane({ id: 'set', camera, planes: [
    { id: 'near', depth: -0.2, children: [] },
    { id: 'subject', depth: 0, children: [dot('mid', 240, 82.5, '#0f0', 8)] },
    { id: 'far', depth: 3, children: [{ id: 'sky', type: 'rect', x: -320, y: -180, width: 960, height: 540, fill: '#00f' }] },
  ] })
  assert.deepEqual(scene.children.map(plane => plane.id), ['set-far', 'set-subject', 'set-near'])
  const [far, mid, front] = scene.children
  for (const f of [0, 15, 30]) {
    near(sample(mid.x, f), sample(camera.x, f))
    near(sample(mid.scale, f), sample(camera.scale, f))
  }
  assert.ok(Math.abs(sample(far.x, 30)) < Math.abs(sample(mid.x, 30)))
  assert.ok(Math.abs(sample(front.x, 30)) > Math.abs(sample(mid.x, 30)))
  assert.ok(sample(far.scale, 30) < sample(mid.scale, 30))
  for (const plane of scene.children) near(sample(plane.scale, 0), 1)
  assert.deepEqual(await pixels([scene], 31, [[30, 160, 90], [30, 20, 20]]), [[0, 255, 0], [0, 0, 255]])
  assert.throws(() => multiplane({ id: 'set', camera, planes: [{ id: 'lens', depth: -0.9, children: [] }] }), /passes through/)
})

test('frameScreenshot keeps the crop aspect and locates details', async () => {
  // Four quadrants; the crop shows the right half.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#f00"/>'
    + '<rect x="200" width="200" height="100" fill="#0f0"/><rect x="200" y="100" width="200" height="100" fill="#00f"/></svg>'
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join((await import('node:os')).tmpdir(), 'kit-camera-'))
  try {
    await writeFile(join(dir, 'shot.svg'), svg)
    const shot = frameScreenshot({ id: 'shot', src: 'shot.svg', source: { width: 400, height: 200 },
      crop: { x: 200, y: 0, width: 200, height: 200 }, x: 40, y: 10, width: 120, bezel: 10, bar: 20 })
    assert.deepEqual(shot.region, { x: 40, y: 10, width: 120, height: 140 })
    const detail = shot.locate({ x: 200, y: 100, width: 200, height: 100 })
    assert.deepEqual(detail, { x: 50, y: 90, width: 100, height: 50 })
    const project: Project = { ...viewport, fps: 30, duration: 1, layers: [shot.layer] }
    validateProject(project)
    const ctx = (await prepare(project, dir)).draw(0).canvas.getContext('2d')
    const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]
    assert.deepEqual(at(100, 60), [0, 255, 0])
    assert.deepEqual(at(100, 120), [0, 0, 255])
    assert.deepEqual(at(45, 100), [32, 36, 47])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('invalid camera input is rejected', () => {
  const stop = { x: 0, y: 0, zoom: 1 }
  assert.throws(() => travelCamera({ viewport, frames: 10, stops: [] }), RangeError)
  assert.throws(() => travelCamera({ viewport, frames: 10, stops: [{ ...stop, at: 0, hold: 5 }, { ...stop, at: 5 }] }), RangeError)
  assert.throws(() => travelCamera({ viewport, frames: 10, stops: [{ ...stop, at: 0, zoom: 0 }] }), RangeError)
  assert.throws(() => lookAt({ x: 0, y: 0, width: 0, height: 1 }, viewport), RangeError)
  assert.throws(() => frameScreenshot({ id: 'a', src: 'a.png', source: viewport, width: 100,
    crop: { x: 300, y: 0, width: 100, height: 100 } }), /inside the image/)
})
