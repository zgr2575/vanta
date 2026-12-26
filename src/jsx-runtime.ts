import type { Group, Label, Layer, Mesh, Path, Picture, Project, Shape } from './types.js'

type Child = JSX.Element | false | null | undefined | Child[]
type Props<T> = Omit<T, 'type'>

// This is a JSX factory, so components return data and have no lifecycle.
export namespace JSX {
  export type Element = Layer | Project | Layer[]
  export interface ElementChildrenAttribute { children: unknown }
  export interface IntrinsicElements {
    movie: Omit<Project, 'layers'> & { children: Child }
    group: Omit<Props<Group>, 'children'> & { children: Child }
    rect: Props<Shape>
    ellipse: Props<Shape>
    path: Props<Path>
    mesh: Props<Mesh>
    text: Omit<Props<Label>, 'text'> & { children: string | number | (string | number)[] }
    image: Props<Picture>
    video: Props<Picture>
  }
}

function flatten(item: Child): Layer[] {
  if (!item) return []
  if (Array.isArray(item)) return item.flatMap(flatten)
  if ('layers' in item) throw new Error('A movie cannot contain another movie')
  return [item]
}

export const Fragment = ({ children }: { children: Child }) => flatten(children)

export function jsx(tag: string | ((props: any) => JSX.Element), props: any): JSX.Element {
  if (typeof tag === 'function') return tag(props)
  const { children, ...attrs } = props
  switch (tag) {
    case 'movie': return { ...attrs, layers: flatten(children) }
    case 'group': return { ...attrs, type: tag, children: flatten(children) }
    case 'text': return { ...attrs, type: tag, text: [children].flat().join('') }
    default: return { ...attrs, type: tag }
  }
}

export { jsx as jsxs, jsx as jsxDEV }
