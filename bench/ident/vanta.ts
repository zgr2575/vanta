import {settle, approach} from './motion.ts'

const animate = (fn: (f: number) => number) => ({
  keyframes: Array.from({length: 180}, (_, f) => [f, fn(f)] as [number, number])
})
const radius = (f: number) => 205 + 31 * settle(f, 0, 10)
const cream = '#f4f0e2'

export default {
  width: 1280, height: 720, fps: 30, duration: 180, background: cream,
  layers: [
    {
      id: 'rays', type: 'group', x: 340, y: 30, width: 600, height: 600,
      rotation: animate(f => f / 180 * 45),
      children: Array.from({length: 24}, (_, i) => {
        const angle = i * Math.PI / 12
        return {
          id: 'ray' + i, type: 'rect', width: 6, height: 40, radius: 3,
          x: animate(f => 297 + radius(f) * Math.sin(angle)),
          y: animate(f => 280 - radius(f) * Math.cos(angle)),
          rotation: i * 15, fill: '#17201e'
        }
      })
    },
    {
      id: 'logo', type: 'group', x: 460, y: 150, width: 360, height: 360,
      scale: animate(f => 0.65 + 0.35 * approach(f, 0, 9)),
      children: [
        {id: 'disc', type: 'ellipse', width: 360, height: 360, fill: '#fa4e20'},
        {id: 'title', type: 'text', text: 'Vanta', y: 130, width: 360, height: 100,
          color: cream, fontFamily: 'Arial', fontWeight: 700, fontSize: 84, lineHeight: 100, align: 'center'}
      ]
    }
  ]
}
