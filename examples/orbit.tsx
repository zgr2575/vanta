/** @jsxRuntime automatic */
/** @jsxImportSource @zgr2575/vanta */
import { animate, tween } from '@zgr2575/vanta'

const paper = '#f4f0e2'
const ink = '#17201e'
const flare = '#fa4e20'
const frames = 180
const phase = (f: number) => 2 * Math.PI * f / frames

function Dial() {
  return <group id="dial" x={540} y={26} width={660} height={660}>
    {Array.from({ length: 120 }, (_, i) =>
      <group id={`tick-${i}`} rotation={i * 3}>
        <rect id={`mark-${i}`} x={329} y={35} width={i % 10 ? 1 : 2}
          height={i % 10 ? 5 : 16} fill={ink} />
      </group>
    )}
    <ellipse id="sun" x={124} y={124} width={412} height={412} fill={flare} />
    <group id="orbits" rotation={tween(-28, 152, frames, 'linear')}>
      {Array.from({ length: 19 }, (_, i) => {
        const h = 28 + i * 28
        return <ellipse id={`orbit-${i}`} x={56} y={330 - h / 2} width={548} height={h}
          stroke={ink} strokeWidth={1.6} fill="transparent" />
      })}
    </group>
    <ellipse id="moon" x={animate(frames, f => 234 + 136 * Math.cos(phase(f)))}
      y={animate(frames, f => 234 - 76 * Math.sin(phase(f)))} width={192} height={192} fill={ink} />
    <ellipse id="pin" x={324} y={324} width={12} height={12} fill={paper} />
  </group>
}

export default <movie width={1280} height={720} fps={30} duration={frames} background={paper}>
  <Dial />
  <group id="legend" x={62} y={60} width={436} height={600}>
    {[0, 1, 2].map(i => <ellipse id={`phase-${i}`} x={16 * i} y={2} width={30} height={30}
      fill={i === 0 ? ink : paper} stroke={ink} strokeWidth={2} />)}
    <text id="series" x={82} y={3} fontSize={22} fontFamily="Arial" color={ink}>Motion studies</text>
    <text id="title" x={-6} y={215} fontFamily="Arial" fontSize={138} color={ink}>Orbit</text>
    <rect id="track" y={412} width={405} height={2} fill={ink} />
    <ellipse id="marker" x={animate(frames, f => 194 - 194 * Math.cos(phase(f)))} y={404}
      width={18} height={18} fill={flare} />
    <text id="period" y={440} fontFamily="Arial" fontSize={22} color={ink}>6 seconds per cycle</text>
    <text id="credit" y={572} fontSize={21} fontFamily="Arial" fontWeight={700} color={ink}>Vanta</text>
  </group>
</movie>
