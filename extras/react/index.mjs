import { Children, createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// React can retry a component. Read its final output instead of pushing into
// a shared array during render. Base64 keeps layer text out of HTML escaping.
function record(layer) {
  return Buffer.from(JSON.stringify(layer)).toString('base64url') + '\n'
}

export function Group({ children, ...props }) {
  return createElement(Fragment, null, record({ ...props, type: 'group' }), children, '/\n')
}

export function Text({ children, ...props }) {
  const text = Children.toArray(children).map(part => {
    if (typeof part !== 'string' && typeof part !== 'number') {
      throw new TypeError('Text children must be strings or numbers')
    }
    return part
  }).join('')
  return record({ ...props, type: 'text', text })
}

function primitive(type) {
  return function Layer({ children, ...props }) {
    if (children != null) throw new TypeError(type + ' cannot contain children')
    return record({ ...props, type })
  }
}

export const Rect = primitive('rect')
export const Ellipse = primitive('ellipse')
export const Image = primitive('image')
export const Video = primitive('video')

export function compose(settings, tree) {
  const layers = []
  const stack = [layers]
  const output = renderToStaticMarkup(tree)
  const invalid = 'Expected Vanta layers. Wrap text in <Text> and remove HTML elements.'
  for (const line of output.split('\n')) {
    if (!line) continue
    if (line === '/' && stack.length > 1) {
      stack.pop()
      continue
    }
    let layer
    try {
      if (!/^[\w-]+$/.test(line)) throw new TypeError(invalid)
      layer = JSON.parse(Buffer.from(line, 'base64url').toString())
    } catch {
      throw new TypeError(invalid)
    }
    if (!layer?.type) throw new TypeError(invalid)
    stack.at(-1).push(layer)
    if (layer.type === 'group') {
      layer.children = []
      stack.push(layer.children)
    }
  }
  if (stack.length !== 1) throw new TypeError(invalid)
  return { ...settings, layers }
}
