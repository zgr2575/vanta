import assert from 'node:assert/strict'
import test from 'node:test'
import { createContext, createElement as h, Fragment, useContext, useMemo } from 'react'
import { compose, Group, Image, Rect, Text, Video } from './index.mjs'

const settings = { width: 640, height: 360, fps: 30, duration: 60 }

test('React resolves context and hooks before Vanta sees the layers', () => {
  const Color = createContext('blue')
  const message = 'Play / stop\n“<demo>” & 🎬'
  function Card() {
    const color = useContext(Color)
    const x = useMemo(() => ({ keyframes: [[0, 15], [12, 40]] }), [])
    return h(Group, { id: 'card', x },
      h(Rect, { id: 'bg', fill: color }),
      h(Group, { id: 'title' }, h(Text, { id: 'copy' }, message, 5)),
    )
  }
  const tree = h(Fragment, null,
    h(Color.Provider, { value: 'red' }, h(Card)),
    false,
    h(Image, { id: 'picture', src: 'pic.png' }),
    h(Video, { id: 'clip', src: 'clip.mp4', volume: 0.5 }),
  )
  const result = compose(settings, tree)
  assert.deepEqual(result, {
    ...settings,
    layers: [
      { id: 'card', type: 'group', x: { keyframes: [[0, 15], [12, 40]] }, children: [
        { id: 'bg', type: 'rect', fill: 'red' },
        { id: 'title', type: 'group', children: [{ id: 'copy', type: 'text', text: message + '5' }] },
      ] },
      { id: 'picture', type: 'image', src: 'pic.png' },
      { id: 'clip', type: 'video', src: 'clip.mp4', volume: 0.5 },
    ],
  })
  assert.deepEqual(compose(settings, tree), result)
  assert.deepEqual(compose(settings, null), { ...settings, layers: [] })
})

test('unsupported DOM or child content fails at authoring time', () => {
  assert.throws(() => compose(settings, h('div', null, 'hello')), /Expected Vanta/)
  assert.throws(() => compose(settings, 'hello'), /Wrap text/)
  assert.throws(() => compose(settings, h(Text, null, h('strong'))), /strings or numbers/)
  assert.throws(() => compose(settings, h(Rect, null, 'x')), /cannot contain/)
})
