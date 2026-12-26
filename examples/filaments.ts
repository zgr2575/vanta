import { defineProject } from '@zgr2575/vanta'
import { filaments } from '@zgr2575/vanta/kit'

const width = 1280, height = 720, frames = 90
const tau = 2 * Math.PI
const { cos, sin } = Math

// One ribbon wraps twice around the axis while weaving over and under three times.
const knot = filaments({
  id: 'knot', width, height, frames, closed: true, strands: 72, samples: 48,
  point(u, v, t) {
    const a = tau * u, phase = tau * t
    const bend = 3 * a + phase
    const twist = 6 * a + 4 * v + phase
    const radius = 0.5 + 0.22 * cos(bend) + 0.13 * cos(twist)
    const angle = 2 * a + 0.1 * cos(2 * a + 2 * phase)
    return [radius * cos(angle), radius * sin(angle), 0.28 * sin(bend) + 0.16 * sin(twist)]
  },
  style(v, t) {
    const glint = cos(tau * (v - t)) ** 16
    const rgb = [65 + 178 * v, 150 - 71 * sin(Math.PI * v) + 70 * v, 253 - 135 * v ** 3]
    return { stroke: 'rgb(' + rgb.map(Math.round).join(',') + ')', strokeWidth: 1.5 + glint, opacity: 0.63 + 0.37 * glint }
  },
})

export default defineProject({ width, height, fps: 30, duration: frames, background: '#0a0a18', layers: [knot] })
