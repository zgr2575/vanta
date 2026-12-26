// Freeze the direction and measurements once. Each renderer paints this same timeline.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import results from '../ident/results.json' with { type: 'json' }

const { approach, settle } = await import(process.argv[2] ?? '../ident/motion.ts')
const paper = '#f4f0e2', ink = '#17201e', sun = '#fa4e20', orange = '#ff7142'
const muted = '#535953', light = '#bbc9c3'
const W = 1920, H = 1080
const cuts = [0, 180, 300, 495, 615, 735, 870, 1005, 1080]
const { vanta, remotion } = results.medians
const times = [vanta.wallSeconds, remotion.wallSeconds]
const agents = Object.values(results.firstVerifiedExport).map(d => d.elapsedSeconds)
const project = { width: W, height: H, fps: 30, duration: cuts.at(-1), background: paper, layers: [] }
let index = 0
let length = 0
const id = () => 'item-' + ++index
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const move = fn => ({ keyframes: series(length, f => [f, +fn(f).toFixed(5)]) })
const settleAt = (from, to, delay = 0, half = 6) => move(f => from + (to - from) * settle(f, delay, half))
const enter = (delay = 0) => move(f => approach(f, delay, 3))
const glide = (from, to) => move(f => from + (to - from) * f / length)

function box(x, y, width, height, fill, opts) {
  return { type: 'rect', id: id(), x, y, width, height, fill, ...opts }
}
function circle(x, y, d, fill, opts) {
  return { ...box(x - d / 2, y - d / 2, d, d, fill), type: 'ellipse', ...opts }
}
function group(children, props = {}) {
  return { type: 'group', id: id(), width: W, height: H, children: children.flat(3), ...props }
}
function label(text, mid, y, fontSize, color = ink, opts = {}) {
  const width = Math.min(2 * Math.min(mid, W - mid), 1780)
  return { type: 'text', id: id(), text, x: mid - width / 2, y: y - fontSize * 0.625,
    width, height: fontSize * 1.25, lineHeight: fontSize * 1.25, align: 'center',
    fontFamily: 'Arial', fontSize, color, ...opts }
}
function face(x, y, radius, color, opts = {}) {
  return group(series(60, i => group([
    box(radius - (i % 5 ? 1 : 3), 0, i % 5 ? 2 : 6, i % 5 ? 10 : 26, color, { radius: 2 }),
  ], { rotation: i * 6, width: radius * 2, height: radius * 2 })), {
    x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius, ...opts,
  })
}
function scene(index, title, note, dark, draw) {
  length = cuts[index + 1] - cuts[index]
  const fg = dark ? paper : ink
  const rule = dark ? '#475450' : '#c1beb1'
  const dim = dark ? light : muted
  const accent = dark ? orange : sun
  const content = draw(fg, dim, accent)
  // Keep labels anchored while a small push carries the eye into the chart.
  if ([1, 2, 3, 5, 6].includes(index)) {
    const chart = group(content.splice(0), {
      scale: move(f => 0.85 + 0.115 * approach(f, 0, 7) + 0.06 * f / length),
    })
    content.push(chart)
  }
  if (index !== 7) {
    content.push(
      circle(117, 68, 24, accent), label('Vanta', 194, 68, 34, fg, { fontWeight: 700 }),
      label('6 s   /   720p   /   30 fps', 1610, 68, 30, dim, { align: 'right', width: 420, x: 1390 }),
      box(108, 111, 1704, 2, rule),
      box(108, 111, glide(1704 * cuts[index] / 1080, 1704 * cuts[index + 1] / 1080), 3, accent),
      label(title, 960, 219, 76, fg, { y: move(f => 172 + 26 * (1 - approach(f, 0, 5))),
        ...(index === 0 ? { duration: 84 } : {}) }),
      label(note, 960, 983, 36, dim),
    )
  }
  if (index === 2 || index === 4) {
    const wipe = move(f => {
      const t = Math.max(0, (f - length + 17) / 16)
      return 0.93 * t ** 2 + 0.09 * t
    })
    content.push(circle(960, 540, 2240, index === 2 ? ink : paper, { scale: wipe }))
  }
  project.layers.push(group([box(0, 0, W, H, dark ? ink : paper), content], {
    id: 'shot-' + index, start: cuts[index], duration: length,
  }))
}

const names = ['Vanta', 'Remotion']
const centers = [544, 1376]
const columns = fn => centers.map((x, i) => fn(x, i, names[i]))

scene(0, 'Two agents. One animation brief.', 'Both clips are the agents’ actual exports.', false, () => [
  label('180 frames from each engine', 960, 219, 76, ink, { start: 84, y: settleAt(194, 172, 0, 5) }),
  ...columns((x, i, name) => [
    // A square crop removes the unused lateral margins of each 16:9 clip.
    group([
      { id: 'clip-' + i, type: 'video', src: 'public/' + name.toLowerCase() + '.mp4',
        x: 30, y: move(f => 10 + 46 * (settle(f, 49, 9) - settle(f, 91, 12))), width: 580, height: 580, fit: 'cover',
        scale: move(f => 1.34 - 0.34 * approach(f, 0, 12) +
          1.925 * settle(f, 49, 9) - 1.845 * settle(f, 91, 12) + 0.04 * f / length) },
    ], { width: 640, height: 555, x: x - 320, y: 292, clip: true }),
    label(name, x, 884, 46, ink, { fontWeight: 700 }),
  ]),
  box(959, 355, 2, 506, '#b8b9ae'),
])

scene(1, 'Brief to verified MP4', 'One run per agent. Remotion needed a JSX settings retry.', false, () => [
  ...columns((x, i, name) => [
    face(x, 573, 244, i ? ink : sun, { rotation: glide(-4, 8), scale: settleAt(0.91, 1, 0, 9) }),
    group([circle(244, 18, 24, i ? ink : sun)], {
      x: x - 244, y: 329, width: 488, height: 488, rotation: settleAt(0, agents[i] * 6, 0, 13),
    }),
    label(agents[i].toFixed(1) + ' s', x, 556, 99, ink, { opacity: enter(i * 4) }),
    label(name, x, 650, 40, muted),
  ]),
])

scene(2, 'Render time after authoring', 'Median of three fresh CLI runs per engine, including H.264 encoding.', false, () => {
  const span = 1224
  const end = f => Math.max(0, (f - 9) / 30)
  return [
    ...[0, 1, 2, 3, 4].map(i => [
      box(340 + span / 4 * i, 356, 2, 338, '#cecbbc'),
      label(i + ' s', 340 + span / 4 * i, 321, 30, muted),
    ]),
    ...times.map((time, i) => {
      const y = 427 + i * 172
      return [
        label(names[i], 193, y, 44, ink, { width: 250, x: 66, align: 'right' }),
        box(340, y - 38, span, 76, '#dad6c8', { radius: 38 }),
        box(340, y - 38, move(f => span * Math.min(time, end(f)) / 4), 76, i ? ink : sun, { radius: 38 }),
        label(time.toFixed(3) + ' s', 1706, y, 46, ink, { opacity: enter(9 + time * 30) }),
      ]
    }),
    group([
      circle(658, 822, 35, sun),
      label((times[1] / times[0]).toFixed(1) + '× faster', 973, 818, 108, ink),
    ], { opacity: enter(128), scale: move(f => 0.91 + 0.09 * approach(f, 128, 9)) }),
    ...series(40, i => label((i / 10).toFixed(1) + ' s', 960, 809, 102, ink, { start: 9 + i * 3, duration: 3 })),
    box(move(f => 338 + span * Math.min(4, end(f)) / 4), 360, 4, 308, ink, { duration: 128 }),
  ]
})

scene(3, 'CPU time and peak memory', 'Core i9-14900K   /   Windows 11   /   Entire process tree, including child processes', true, (fg, dim, accent) => [
  ...columns((x, i, name) => {
    const item = i ? remotion : vanta
    const color = i ? fg : accent
    return [
      label(name, x, 358, 48, fg, { fontWeight: 700 }),
      ...series(40, n => {
        const amount = Math.max(0, Math.min(1, item.cpuSeconds * 4 - n))
        const h = 140 * amount
        return box(x - 300 + n * 15, move(f => 597 - 12 - h * settle(f, 4 + n * 0.5, 8)),
          9, move(f => 12 + h * settle(f, 4 + n * 0.5, 8)), amount ? color : '#64716b', { radius: 4 })
      }),
      label(item.cpuSeconds.toFixed(2) + ' CPU s', x, 700, 76, fg, { opacity: enter(9) }),
      label(Math.round(item.peakJobMemoryBytes / 1048576).toLocaleString('en-US') + ' MiB peak commit', x, 817, 41, dim, { opacity: enter(31) }),
    ]
  }),
  box(959, 340, 2, 530, '#475450'),
])

scene(4, 'Both used CPU encoding', 'RTX 5060 Ti   /   Whole GPU sampled every 100 ms, including background activity', true, (fg, dim, accent) => [
  ...columns((x, i, name) => {
    const stat = (i ? remotion : vanta).gpu.during
    return [
      ...series(8, n => circle(x, 543, 414 - n * 21, 'transparent', {
        stroke: n === 0 ? (i ? fg : accent) : '#44524f', strokeWidth: n ? 2 : 4,
        scale: move(f => 1 - 0.17 * (1 - approach(f, 2 * n, 8)) + 0.025 * Math.sin(f / 17 + n * 0.47)),
      })),
      label(stat.meanUtilizationPercent.toFixed(1) + '%', x, 526, 88, fg),
      label(name, x, 605, 38, dim),
      label('GPU load   ·   ' + stat.sampleCount + ' samples', x, 820, 40, fg),
      group([circle(207, 0, 20, i ? fg : accent)], {
        x: x - 207, y: 336, width: 414, height: 414, rotation: glide(0, i ? -360 : 360),
      }),
    ]
  }),
  label('Median of per-run averages', 960, 903, 32, dim),
])

scene(5, 'What would 1,000 renders cost?', 'Model only. Excludes agent fees, licenses, storage and billing minimums.', false, () => [
  ...columns((x, i, name) => [
    label(name, x, 383, 48, ink, { fontWeight: 700 }),
    label('$' + (times[i] * 1000 / 3600).toFixed(2), x, 555, 144, ink, { opacity: enter(5 + i * 6) }),
    box(x - 278, 680, 556, 34, '#d9d6ca', { radius: 17 }),
    box(x - 278, 680, settleAt(0, 556 * times[i] / times[1], 2 + i * 5, 10), 34, i ? ink : sun, { radius: 17 }),
  ]),
  label('Assuming $1 per machine-hour, billed by the second', 960, 838, 48, ink, { opacity: enter(12) }),
  box(959, 315, 2, 465, '#c1beb1'),
])

scene(6, 'An agent can inspect the layout', 'Frame 60 of the Vanta export. Bounds rounded to the nearest pixel.', false, () => [
  group([
    circle(360, 360, 414, sun),
    label('Vanta', 360, 360, 97, '#fff', { fontWeight: 700 }),
    box(153, 302.5, 414, 115, 'transparent', { stroke: ink, strokeWidth: 3 }),
    ...[153, 567].flatMap(x => [303, 417].map(y => box(x - 7, y - 7, 14, 14, ink))),
    face(360, 360, 288, ink, { rotation: glide(4, 20) }),
  ], { width: 720, height: 720, x: 161, y: 237, scale: settleAt(0.88, 1, 0, 16) }),
  label('vanta inspect', 1350, 418, 59, ink, { width: 760, x: 1025, align: 'left', fontWeight: 700 }),
  ...['Layer', 'Position', 'Size'].map((line, i) => [
    label(line, 1140, 533 + i * 115, 46, muted, { width: 250, x: 1025, align: 'left', opacity: enter(12 + i * 16) }),
    label(['title', '461, 280', '359 × 100 px'][i], 1490, 533 + i * 115, 48, ink,
      { width: 458, x: 1260, align: 'left', opacity: enter(12 + i * 16) }),
  ]),
  box(1025, 478, settleAt(0, 644, 0, 9), 3, ink),
])

scene(7, '', '', false, () => [
  face(960, 499, 328, ink, { rotation: glide(-6, 13), scale: move(f => 0.76 + 0.24 * approach(f, 0, 8)) }),
  circle(960, 499, 482, sun, { scale: move(f => 0.72 + 0.28 * approach(f, 0, 8)) }),
  label('Vanta', 960, 499, 110, '#fff', { fontWeight: 700 }),
  label('github.com/zgr2575/vanta', 960, 918, 48, ink, { opacity: enter(6) }),
])

const out = join(import.meta.dirname, '../out/showcase')
mkdirSync(join(out, 'public'), { recursive: true })
writeFileSync(join(out, 'scene.json'), JSON.stringify(project))
