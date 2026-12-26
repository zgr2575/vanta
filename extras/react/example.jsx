/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { createContext, useContext } from 'react'
import { compose, Group, Rect, Text } from './index.mjs'

const Accent = createContext('#fa4e20')

function Title({ children }) {
  const color = useContext(Accent)
  return (
    <Group id="card" x={80} y={230}>
      <Rect id="line" width={{ keyframes: [[0, 0], [24, 780]], ease: 'out' }} height={8} fill={color} />
      <Text id="heading" y={32} fontSize={108} fontWeight={700} color={color}>{children}</Text>
    </Group>
  )
}

export default compose(
  { width: 1280, height: 720, background: '#17201e', fps: 30, duration: 90 },
  <Accent.Provider value="#f4f0e2">
    <Title>After dark</Title>
  </Accent.Provider>,
)
