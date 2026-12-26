export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'step'
export type Scalar = number | {
  keyframes: [frame: number, value: number][]
  ease?: Ease
}

interface Base {
  id: string
  /** Frame offsets relative to the parent. The out point is exclusive. */
  start?: number
  duration?: number
  x?: Scalar
  y?: Scalar
  width?: Scalar
  height?: Scalar
  opacity?: Scalar
  rotation?: Scalar
  scale?: Scalar
}

export interface Group extends Base {
  type: 'group'
  children: Layer[]
  clip?: boolean
}
export interface Shape extends Base {
  type: 'rect' | 'ellipse'
  fill: string
  radius?: Scalar
  stroke?: string
  strokeWidth?: Scalar
}
export interface Label extends Base {
  type: 'text'
  text: string
  color?: string
  fontFamily?: string
  fontSize?: Scalar
  fontWeight?: number
  lineHeight?: number
  align?: 'left' | 'center' | 'right'
  wrap?: boolean
}
export interface Picture extends Base {
  type: 'image' | 'video'
  src: string
  fit?: 'cover' | 'contain' | 'stretch'
  /** Start offset in source seconds. Video audio is opt-in. */
  trim?: number
  volume?: number
}
export type Layer = Group | Shape | Label | Picture
export interface Track {
  src: string
  start?: number
  duration?: number
  trim?: number
  volume?: number
}
export interface Project {
  width: number
  height: number
  fps: number
  duration: number
  background?: string
  fonts?: { family: string, src: string }[]
  layers: Layer[]
  audio?: Track[]
}
export interface Issue {
  severity: 'warning' | 'error'
  code: string
  message: string
  id?: string
  frame?: number
  path?: string
}
export interface Bounds {
  id: string
  type: Layer['type']
  x: number
  y: number
  width: number
  height: number
  opacity: number
  text?: string
}
