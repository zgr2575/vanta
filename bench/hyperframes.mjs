import { styleAt } from './scenes.mjs'

export function html({ width, height, fps, duration, layers, background }) {
  const seconds = duration / fps
  const elements = layers.map(layer => layer.type === 'video'
    ? `<video id="${layer.id}" src="${layer.src}" muted playsinline data-start="0" data-duration="${seconds}" data-track-index="0"></video>`
    : `<div id="${layer.id}">${layer.text ?? ''}</div>`
  )
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0 }
    main { position: relative; background: ${background}; width: ${width}px; height: ${height}px; }
  </style>
</head>
<body>
  <main id="stage" data-composition-id="stage" data-no-timeline data-start="0" data-duration="${seconds}"
      data-width="${width}" data-height="${height}" data-fps="${fps}">
    ${elements.join('\n    ')}
  </main>
  <script>
    ${styleAt}
    const layers = ${JSON.stringify(layers)};
    function render(time) {
      for (const layer of layers) {
        const element = document.getElementById(layer.id);
        Object.assign(element.style, styleAt(layer, Math.round(time * ${fps})));
      }
    }
    render(0);
    window.__hyperframes.registerFrameSource({element: document.getElementById('stage'), render});
  </script>
</body>
</html>`
}
