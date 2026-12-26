import {
  defineProject, easings, focusCamera, follow, tweenWith, type Layer, type Region, type Scalar,
} from '@zgr2575/vanta'

// An approval in a fictional purchasing tool. Every frame number lives here.
const fps = 30
const duration = 240
const beat = { cursor: 20, toRow: 34, select: 62, toApproval: 86, approve: 128, wide: 164 }
const viewport = { width: 1280, height: 720 }
const ink = '#1b2433', muted = '#5a6577', line = '#e3e7ee', violet = '#5b4be0', green = '#16845b'

const rows = [
  ['Studio lights', 'Mara', '$1,240'], ['Conference travel', 'Idris', '$890'],
  ['Design licences', 'Noor', '$2,160'], ['Desk chairs', 'Tomas', '$1,475'],
]
const rowY = (i: number) => 176 + i * 92
const regions = {
  row: { x: 72, y: rowY(2) - 46, width: 640, height: 168 },
  // Extra height below the panel leaves room for a caption.
  approval: { x: 752, y: 160, width: 456, height: 444 },
} satisfies Record<string, Region>

const camera = focusCamera({ viewport, regions, moves: [
  { at: beat.toRow, frames: 36, to: 'row', maxZoom: 1.5 },
  { at: beat.toApproval, frames: 36, to: 'approval', maxZoom: 1.5 },
  { at: beat.wide, frames: 40, to: 'stage' },
] })

// Destinations can change before the last one is reached.
const settle = (keyframes: [number, number][], seconds = 0.4) =>
  follow({ keyframes, ease: 'step' }, { fps, frames: duration, settle: seconds })
const press = (at: number) => settle([[0, 1], [at, 0.95], [at + 4, 1]], 0.2)
const reveal = (at: number): Scalar => tweenWith(0, 1, 12, easings.enter, at)

// Two moves on one track: finish the first, then concatenate the second.
const cursor = (a: number, b: number, c: number) => ({ keyframes: [
  ...tweenWith(a, b, 38, easings.travel, beat.cursor).keyframes,
  ...tweenWith(b, c, 32, easings.travel, beat.toApproval + 4).keyframes,
] })

const text = (id: string, value: string, x: number, y: number, fontSize = 18, color = ink): Layer =>
  ({ id, type: 'text', text: value, x, y, fontSize, color, fontFamily: 'Arial' })

const caption = (id: string, value: string, start: number, end: number): Layer => ({
  id, type: 'group', start, duration: end - start, x: 390, width: 500, height: 52,
  y: tweenWith(660, 640, 14, easings.enter), opacity: tweenWith(0, 1, 10, easings.enter),
  children: [
    { id: id + '-plate', type: 'rect', fill: ink, radius: 26 },
    { id: id + '-text', type: 'text', text: value, y: 14, width: 500, align: 'center',
      fontSize: 20, color: '#fff', fontFamily: 'Arial' },
  ],
})

export default defineProject({
  ...viewport, fps, duration, background: '#eef0f6',
  layers: [
    { id: 'camera', type: 'group', ...camera, children: [
      text('title', 'Purchase requests', 72, 58, 34),
      { ...text('subtitle', `${rows.length} waiting for review`, 72, 104, 18, muted), duration: beat.approve + 4 },
      { ...text('remaining', `${rows.length - 1} waiting for review`, 72, 104, 18, muted), start: beat.approve + 4 },
      { id: 'list', type: 'rect', x: 72, y: 160, width: 640, height: 384, fill: '#fff', radius: 16, stroke: line },
      { id: 'selection', type: 'rect', x: 84, width: 616, height: 76, radius: 12, fill: '#ecebff',
        y: settle([[0, rowY(0)], [48, rowY(1)], [54, rowY(2)]]) },
      ...rows.flatMap(([name, person, amount], i): Layer[] => [
        text(`name-${i}`, name, 108, rowY(i) + 15, 20),
        text(`person-${i}`, person, 108, rowY(i) + 43, 15, muted),
        text(`amount-${i}`, amount, 590, rowY(i) + 27, 20),
      ]),
      { id: 'panel', type: 'rect', x: 752, y: 160, width: 456, height: 384, fill: '#fff', radius: 16, stroke: line },
      { id: 'detail', type: 'group', start: beat.select, opacity: reveal(0),
        x: tweenWith(24, 0, 18, easings.enter), children: [
          text('detail-name', 'Design licences', 784, 192, 26),
          text('detail-note', 'Requested by Noor for 12 seats', 784, 230, 17, muted),
          text('budget', 'Team budget used', 784, 300, 17, muted),
          { id: 'meter', type: 'rect', x: 784, y: 332, width: 392, height: 12, radius: 6, fill: line },
          { id: 'used', type: 'rect', x: 784, y: 332, height: 12, radius: 6, fill: violet,
            width: follow({ keyframes: [[0, 210], [beat.approve - beat.select + 6, 294]], ease: 'step' },
              { fps, frames: duration - beat.select, settle: 0.8 }) },
        ] },
      { id: 'button', type: 'group', x: 784, y: 444, width: 392, height: 60, scale: press(beat.approve),
        opacity: reveal(beat.select),
        children: [
          { id: 'button-fill', type: 'rect', fill: violet, radius: 12 },
          { id: 'button-text', type: 'text', text: 'Approve request', y: 18, width: 392, align: 'center',
            fontSize: 20, color: '#fff', fontFamily: 'Arial', duration: beat.approve + 4 },
          { id: 'approved', type: 'group', start: beat.approve + 4, opacity: reveal(0), children: [
            { id: 'approved-fill', type: 'rect', fill: green, radius: 12 },
            { id: 'approved-text', type: 'text', text: 'Approved', y: 18, width: 392, align: 'center',
              fontSize: 20, color: '#fff', fontFamily: 'Arial' },
          ] },
        ] },
      { id: 'cursor', type: 'path', d: 'M0 0 L0 24 L6 18 L11 28 L16 26 L11 16 L19 16 Z', width: 20, height: 28,
        fill: ink, stroke: '#fff', strokeWidth: 2, x: cursor(620, 430, 1090), y: cursor(610, rowY(2) + 34, 474) },
    ] },
    caption('caption-review', 'Open a request to see its budget', 72, 118),
    caption('caption-approve', 'Approve it in the same place', 138, 226),
  ],
})
