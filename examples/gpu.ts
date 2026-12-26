import { animate, defineProject, type Shape } from '@zgr2575/vanta'

// Two moving wave fronts fold a grid of opaque tiles over itself. The motion
// loops every three seconds. Rounding at authoring time keeps the edges crisp.
const duration = 90
const palette = ['#254798', '#206fbb', '#109ccc', '#10c7c6', '#39e2c1', '#b9f896', '#fff09a']
const layers: Shape[] = []
for (let row = 0; row < 60; row++) {
  for (let col = 0; col < 120; col++) {
    const u = col / 119, v = row / 59
    const a = 8 * u + 5 * v
    const b = 13 * u - 6 * v
    const fill = palette[Math.round((0.5 + 0.5 * Math.cos(5 * v - 3 * u)) * (palette.length - 1))]
    layers.push({
      type: 'rect', id: `tile-${row}-${col}`, fill, x: 41 + col * 10, width: 8, height: 5,
      y: animate(duration, frame => {
        const t = 2 * Math.PI * frame / duration
        return Math.round(122 + row * 8 + 72 * Math.sin(a - t) + 34 * Math.sin(b + t))
      }),
    })
  }
}

export default defineProject({ width: 1280, height: 720, fps: 30, duration, background: '#07162b', layers })
