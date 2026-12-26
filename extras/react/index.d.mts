import type { ReactNode } from 'react'
import type { Project, Group as GroupLayer, Label, Picture, Shape } from '@zgr2575/vanta'

export function compose(settings: Omit<Project, 'layers'>, tree: ReactNode): Project
export function Group(props: Omit<GroupLayer, 'type' | 'children'> & { children?: ReactNode }): ReactNode
export function Text(props: Omit<Label, 'type' | 'text'> & {
  children: string | number | (string | number)[]
}): ReactNode
export function Rect(props: Omit<Shape, 'type'>): ReactNode
export function Ellipse(props: Omit<Shape, 'type'>): ReactNode
export function Image(props: Omit<Picture, 'type' | 'volume' | 'trim'>): ReactNode
export function Video(props: Omit<Picture, 'type'>): ReactNode
