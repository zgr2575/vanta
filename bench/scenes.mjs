const frame = {
  width: 1280,
  height: 720,
  fps: 30,
  duration: 120,
  background: '#111827',
}

const move = (from, to) => ({ keyframes: [[0, from], [frame.duration - 1, to]] })
const label = {
  type: 'text',
  id: 'title',
  text: 'Signal report',
  fontFamily: 'Arial',
  fontWeight: 700,
  color: '#ffffff',
  wrap: false,
}

export const scenes = {
  text: {
    ...frame,
    layers: [
      { ...label, x: move(96, 480), y: 300, fontSize: 88, lineHeight: 120 },
    ],
  },
  chart: {
    ...frame,
    layers: Array.from({ length: 16 }, (_, i) => {
      const height = 280 + (i * 107) % 280
      return {
        type: 'rect',
        id: 'bar-' + i,
        x: 96 + i * 69,
        y: move(580, 620 - height),
        width: 50,
        height: move(40, height),
        fill: '#44d4b3',
      }
    }),
  },
  overlay: {
    ...frame,
    layers: [
      { type: 'video', id: 'source', src: 'signal.mp4', width: frame.width, height: frame.height },
      { type: 'rect', id: 'panel', x: move(96, 536), y: 500, width: 360, height: 112, fill: '#111827' },
      { ...label, x: move(120, 560), y: 524, fontSize: 48, lineHeight: 64 },
    ],
  },
}

// The two browser renderers share CSS and interpolate the same endpoints.
// Keep this function standalone so we can embed it in the generated HTML.
export function styleAt(layer, frame) {
  function px(value = 0) {
    if (typeof value === 'number') return value + 'px'
    const [[, from], [end, to]] = value.keyframes
    return (from + (to - from) * (frame / end)) + 'px'
  }
  const style = { position: 'absolute', left: px(layer.x), top: px(layer.y) }
  if (layer.type === 'text') {
    style.font = layer.fontWeight + ' ' + px(layer.fontSize) + '/' + px(layer.lineHeight) + ' ' + layer.fontFamily
    style.color = layer.color
    style.whiteSpace = 'nowrap'
  } else {
    style.width = px(layer.width)
    style.height = px(layer.height)
    if (layer.fill) style.background = layer.fill
  }
  return style
}
