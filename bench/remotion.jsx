import React from 'react'
import { AbsoluteFill, Composition, OffthreadVideo, registerRoot, staticFile, useCurrentFrame } from 'remotion'
import { scenes, styleAt } from './scenes.mjs'

function Scene({ name }) {
  const frame = useCurrentFrame()
  const { background, layers } = scenes[name]
  return (
    <AbsoluteFill style={{ background }}>
      {layers.map(layer => {
        const style = styleAt(layer, frame)
        return layer.type === 'video'
          ? <OffthreadVideo key={layer.id} muted src={staticFile(layer.src)} style={style} />
          : <div key={layer.id} style={style}>{layer.text}</div>
      })}
    </AbsoluteFill>
  )
}

function Root() {
  return Object.entries(scenes).map(([name, { width, height, fps, duration }]) => (
    <Composition key={name} id={name} component={Scene} defaultProps={{ name }}
      width={width} height={height} fps={fps} durationInFrames={duration} />
  ))
}
registerRoot(Root)
