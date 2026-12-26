import { animate, defineProject, type Shape } from '@zgr2575/vanta'

// One cycle, sampled without duplicating frame zero at the seam.
const fps = 30
const duration = 6 * fps
const phase = (frame: number) => frame / duration * 2 * Math.PI
const sky = '#fff6e0'
const sea = '#16334c'
const sun = '#f5592c'

const water = Array.from({ length: 80 }, (_, i): Shape => {
  const x = i * 16
  const angle = i / 80 * 2 * Math.PI
  const swell = (t: number) => 54 * Math.sin(2 * angle - t) + 25 * Math.sin(3 * angle + t)
  return {
    id: 'wave-' + i, type: 'rect', x, width: 14, height: 390, radius: 7, fill: sea,
    y: animate(duration, f => 440 + swell(phase(f))),
  }
})

export default defineProject({
  width: 1280, height: 720, duration, fps, background: sky,
  layers: [
    {
      type: 'ellipse', id: 'sun', fill: sun, width: 280, height: 280, x: 500,
      y: animate(duration, f => 206 + 60 * Math.cos(phase(f))),
    },
    {
      type: 'text', id: 'place', text: 'Morning swell', color: sea, align: 'center',
      width: 1280, y: 62, fontFamily: 'Arial', fontSize: 40,
    },
    ...water,
  ],
})
