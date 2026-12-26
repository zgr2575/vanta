import { defineProject, tween, type Label } from '@zgr2575/vanta'
import { contact, pointer, uiLayout } from '@zgr2575/vanta/kit'

// Open the first review. The second row makes room and keeps its labels.
const fps = 30, click = 34, width = 1280, height = 720
const ink = '#182439', blue = '#215ed1'
const layout = uiLayout({
  first: { x: 210, y: 260, width: 860, height: 108 },
  second: { x: 210, y: 384, width: 860, height: 108 },
  trigger: { x: 830, y: 285, width: 204, height: 58 },
}, [
  { at: click, frames: 20, to: { first: { y: 194, height: 262 }, second: { y: 472 }, trigger: { y: 219 } } },
])
const target = layout.at('trigger', click)
const font = { fontFamily: 'Arial', fontSize: 28, color: ink }
const label = (id: string, text: string, row: 'first' | 'second'): Label => ({
  id, type: 'text', text, ...font, fontWeight: 600, ...layout.pin(row, { u: 0, v: 0, dx: 36, dy: 37 }),
})

export default defineProject({
  width, height, duration: 102, fps, background: '#edf1f8',
  layers: [
    { type: 'text', text: 'Review changes', id: 'heading', ...layout.pin('first', { u: 0, v: 0, dy: -98 }),
      ...font, fontSize: 54, fontWeight: 600 },
    { type: 'rect', id: 'first', ...layout.boxes.first, radius: 22, fill: '#fff' },
    label('primary', 'Delivery window', 'first'),
    { type: 'rect', id: 'trigger', ...layout.boxes.trigger, radius: 29, fill: blue },
    { type: 'text', id: 'show', ...layout.boxes.trigger, duration: click, text: 'Show details',
      ...font, fontSize: 23, color: '#fff', align: 'center', lineHeight: 58 },
    { type: 'group', id: 'updated', ...layout.boxes.trigger, children: [
      { type: 'text', id: 'hide', start: click, text: 'Hide details', ...font, fontSize: 23,
        width: target.width, color: '#fff', align: 'center', lineHeight: 58 },
    ] },
    { type: 'group', id: 'details', ...layout.boxes.first, clipRadius: 22, children: [
      { type: 'rect', id: 'rule', x: 36, y: 108, height: 2, width: 788, fill: '#e5e9f0', start: click + 3 },
      { type: 'text', id: 'before', x: 36, y: 144, text: '10:30', ...font, color: '#66758a', fontSize: 52,
        start: click + 12, opacity: tween(0, 1, 7) },
      { type: 'path', id: 'arrow', d: 'M215 175H279M266 162L279 175L266 188', stroke: blue,
        strokeWidth: 4, start: click + 16, strokeProgress: tween(0, 1, 12, 'out'), lineCap: 'round' },
      { type: 'text', id: 'after', x: 328, y: 144, text: '11:15', ...font, color: blue, fontSize: 52,
        start: click + 25, opacity: tween(0, 1, 8) },
    ] },
    { type: 'rect', id: 'second', ...layout.boxes.second, radius: 22, fill: '#fff' },
    label('secondary', 'Drop-off address', 'second'),
    { type: 'text', id: 'unchanged', text: 'Unchanged', ...font, color: '#50647b', fontSize: 24,
      ...layout.pin('second', { u: 1, dx: -210, dy: -15 }), width: 174, align: 'right' },
    { type: 'group', id: 'reaction', ...layout.boxes.trigger, children: [
      contact({ id: 'click', fps, at: click, region: { ...target, x: 0, y: 0 }, color: blue, radius: 29 }),
    ] },
    pointer({ id: 'hand', fps, from: { x: 1130, y: 536 }, moves: [
      { at: 3, frames: 26, to: { x: target.x + target.width * .77, y: target.y + target.height * .75 } },
    ], clicks: [click], retreat: { at: click + 1, frames: 11, by: { x: 72, y: 74 } } }),
  ],
})
