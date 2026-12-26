/** @jsxImportSource react */
import React from 'react';
import {AbsoluteFill, Composition, registerRoot, useCurrentFrame} from 'remotion';
import {settle, approach} from './motion.ts';

function Ident() {
  const frame = useCurrentFrame();
  const radius = 205 + 31 * settle(frame, 0, 10);
  const scale = 0.65 + 0.35 * approach(frame, 0, 9);
  const cream = '#f4f0e2';
  return <AbsoluteFill style={{backgroundColor: cream}}>
    <div style={{position: 'absolute', left: 640, top: 330, width: 0, height: 0, transform: 'rotate(' + frame / 180 * 45 + 'deg)'}}>
      {Array.from({length: 24}, (_, i) => <div key={i} style={{
        position: 'absolute', top: -20, left: -3, width: 6, height: 40,
        borderRadius: 3, backgroundColor: '#17201e',
        transform: 'rotate(' + i * 15 + 'deg) translateY(-' + radius + 'px)'
      }} />)}
    </div>
    <div style={{position: 'absolute', left: 460, top: 150, width: 360, height: 360,
      backgroundColor: '#fa4e20', borderRadius: '50%', transform: 'scale(' + scale + ')',
      display: 'flex', justifyContent: 'center', alignItems: 'center',
      color: cream, font: 'bold 84px/100px Arial'}}>Vanta</div>
  </AbsoluteFill>;
}
registerRoot(() => <Composition id="Ident" component={Ident} width={1280} height={720} fps={30} durationInFrames={180}/>);
