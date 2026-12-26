/** @jsxImportSource react */
import React from 'react'
import {
  AbsoluteFill, Composition, Easing, OffthreadVideo, Sequence, interpolate,
  registerRoot, staticFile, useCurrentFrame,
} from 'remotion'
import scene from '../out/showcase/scene.json'

const easings = {
  linear: Easing.linear,
  in: Easing.cubic,
  out: Easing.out(Easing.cubic),
  inOut: Easing.inOut(Easing.cubic),
}

// Split each track into Remotion's input and output ranges once per page.
const tracks = new WeakMap()
function sample(value, frame, fallback = 0) {
  if (value == null) return fallback
  if (typeof value === 'number') return value
  if (value.keyframes.length === 1) return value.keyframes[0][1]
  if (!tracks.has(value)) {
    tracks.set(value, {
      frames: value.keyframes.map(([at]) => at),
      values: value.keyframes.map(([, level]) => level),
    })
  }
  const { frames, values } = tracks.get(value)
  return interpolate(frame, frames, values, {
    easing: easings[value.ease ?? 'linear'],
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
}

function Layer({ layer, frame, parentStart, parentWidth, parentHeight }) {
  const start = parentStart + (layer.start ?? 0)
  const local = frame - start
  if (local < 0 || local >= (layer.duration ?? Infinity)) return null
  const at = (value, fallback) => sample(value, local, fallback)
  const opacity = at(layer.opacity, 1)
  const scale = at(layer.scale, 1)
  const rotation = at(layer.rotation)
  const fontSize = at(layer.fontSize, 32)
  const lineHeight = layer.lineHeight ?? fontSize * 1.2
  const width = at(layer.width, parentWidth)
  const height = at(layer.height, layer.type === 'text' ? lineHeight : parentHeight)
  if (opacity <= 0 || !scale || width <= 0 || height <= 0) return null
  const style = {
    position: 'absolute', left: at(layer.x), top: at(layer.y), width, height, opacity,
    transformOrigin: 'center',
    transform: rotation || scale !== 1 ? `rotate(${rotation}deg) scale(${scale})` : undefined,
  }

  if (layer.type === 'group') {
    return (
      <div style={{ ...style, overflow: layer.clip ? 'hidden' : 'visible' }}>
        {layer.children.map(child => (
          <Layer key={child.id} layer={child} frame={frame} parentStart={start}
            parentWidth={width} parentHeight={height} />
        ))}
      </div>
    )
  }

  if (layer.type === 'video') {
    // Sequence resets the media clock at the clip's absolute in point.
    const src = staticFile(layer.src.replace(/^public\//, ''))
    const trimBefore = Math.round((layer.trim ?? 0) * scene.fps)
    const objectFit = layer.fit === 'stretch' ? 'fill' : layer.fit ?? 'cover'
    return (
      <Sequence from={start} layout="none">
        <OffthreadVideo src={src} muted trimBefore={trimBefore} style={{ ...style, objectFit }} />
      </Sequence>
    )
  }

  if (layer.type === 'text') {
    return (
      <div style={{
        ...style, color: layer.color ?? '#fff', fontFamily: layer.fontFamily ?? 'Arial',
        fontSize, fontWeight: layer.fontWeight ?? 400, lineHeight: lineHeight + 'px',
        whiteSpace: 'pre', textAlign: layer.align ?? 'left',
      }}>{layer.text}</div>
    )
  }

  // SVG puts the stroke on both sides of the path, including rounded corners.
  const radius = Math.max(0, Math.min(at(layer.radius), width / 2, height / 2))
  return (
    <svg style={{ ...style, overflow: 'visible' }} fill={layer.fill}
      stroke={layer.stroke} strokeWidth={at(layer.strokeWidth, 1)}>
      {layer.type === 'ellipse'
        ? <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} />
        : <rect width={width} height={height} rx={radius} />}
    </svg>
  )
}

function Showcase() {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: scene.background ?? '#000' }}>
      {scene.layers.map(layer => (
        <Layer key={layer.id} layer={layer} frame={frame} parentStart={0}
          parentWidth={scene.width} parentHeight={scene.height} />
      ))}
    </AbsoluteFill>
  )
}

function Root() {
  return <Composition id="Showcase" component={Showcase} width={scene.width}
    height={scene.height} fps={scene.fps} durationInFrames={scene.duration} />
}

registerRoot(Root)
