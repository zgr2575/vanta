import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const categories = ['type', 'ui', 'turns', 'camera', 'objects', 'filaments', 'effects', 'timing', 'audio']
const usage = 'node library.mjs [keyword] [--category ' + categories.join('|') + '] [--show name]'
const packageName = '@zgr2575/vanta'
const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
const compact = text => text.replace(/\s+/g, ' ').trim()

function findKit() {
  const roots = [resolve(import.meta.dirname, '../../..')]
  for (let cwd = process.cwd(); ; cwd = dirname(cwd)) {
    roots.push(join(cwd, 'node_modules', packageName))
    if (cwd === dirname(cwd)) break
  }
  roots.push(process.cwd())
  for (const root of roots) {
    const files = categories.flatMap(category => {
      const built = join(root, 'dist/src/kit', category + '.d.ts')
      const file = existsSync(built) ? built : join(root, 'src/kit', category + '.ts')
      return existsSync(file) ? [{ category, file, docs: join(root, 'docs/kit', category + '.md') }] : []
    })
    if (files.length) return files
  }
  throw new Error('No kit declarations or sources found. Run from a Vanta checkout or a project with @zgr2575/vanta installed.')
}

// Read the public declarations as text. Source fallback only needs the header
// of a function, never its body. The kit uses top-level named exports.
function declarations(file) {
  const text = read(file)
  const result = []
  for (const match of text.matchAll(/^(?:export (?:declare )?(?:async )?|(?=type |interface ))(function|const|type|interface|class|enum) ([$\w]+)/gm)) {
    const [, kind, name] = match
    const comment = text.slice(0, match.index).trimEnd()
    const start = comment.lastIndexOf('/**')
    const description = start >= 0 && comment.indexOf('*/', start) === comment.length - 2
      ? compact(comment.slice(start + 3, -2).replace(/^\s*\* ?/gm, '')) : ''
    const lines = text.slice(match.index).split('\n')
    let end = 1
    while (end < lines.length && /^[ \t]+\S/.test(lines[end])) end++
    if (/^[})\]]/.test(lines[end])) end++
    let declaration = lines.slice(0, end).join('\n').trimEnd()
    if (!file.endsWith('.d.ts')) {
      if (kind === 'function') {
        // Account for object destructuring inside the parameter list.
        let depth = 0
        for (let i = declaration.indexOf('('); i >= 0 && i < declaration.length; i++) {
          if (declaration[i] === '(') depth++
          if (declaration[i] === ')' && !--depth) {
            const body = declaration.indexOf('{', i)
            if (body > 0) declaration = declaration.slice(0, body).trimEnd()
            break
          }
        }
      } else if (kind === 'const') {
        const arrow = declaration.indexOf('=>')
        declaration = arrow >= 0 && /^export const \w+\s*=\s*\(/.test(declaration)
          ? declaration.slice(0, arrow).trimEnd() + ' => ...'
          : declaration.split(/\s+=\s+/)[0]
      }
    }
    result.push({ name, kind, exported: match[0].startsWith('export '),
      typeOnly: kind === 'type' || kind === 'interface', declaration, description })
  }
  return result
}

function entries({ category, file, docs }) {
  const markdown = existsSync(docs) ? read(docs) : ''
  const examples = [...markdown.matchAll(/^```(?:tsx?|jsx?)?(?:[ \t]+[^\n]*)?\n([\s\S]*?)^```/gm)]
  const prose = markdown.replace(/^```[^\n]*\n[\s\S]*?^```/gm, '').split(/\n\s*\n|\n(?=\|)/)
  return declarations(file).map(entry => {
    const word = new RegExp('\\b' + entry.name.replaceAll('$', '\\$') + '\\b')
    const note = prose.find(p => word.test(p) && !p.startsWith('#'))
    const block = examples.find(m => word.test(m[1].replace(/^import\s+[^'"]+from\s+['"][^'"]+['"];?/gm, '')))
    const exampleLine = block && markdown.slice(0, block.index).split('\n').length + 1
    const example = block?.[1].trim()
    const summary = entry.description || compact(note || '')
    return { ...entry, category, summary, example, exampleLine, note, file: relative('.', file),
      docs: markdown ? relative('.', docs) : undefined }
  })
}

function search({ category, show }, terms) {
  if (category && !categories.includes(category)) throw new Error(usage)
  const all = findKit().flatMap(entries)
  const available = all.filter(item => item.exported && (!category || item.category === category))
  if (show) {
    const hits = available.filter(item => item.name.toLowerCase() === show.toLowerCase())
    if (!hits.length) throw new Error('Unknown export ' + show + '. Search without --show to list names.')
    return hits.map(item => {
      const signatures = [item.declaration]
      const seen = new Set([item.name])
      for (const signature of signatures) {
        const words = signature.replace(/\/\*[\s\S]*?\*\//g, '').match(/[$\w]+/g) || []
        for (const word of words) {
          if (seen.has(word)) continue
          seen.add(word)
          const type = all.find(t => t.category === item.category && t.typeOnly && t.name === word)
          if (type) signatures.push(type.declaration)
        }
      }
      const { name, kind, category, declaration, summary, example, exampleLine, file, docs } = item
      return { name, kind, category, summary, import: 'import ' + (item.typeOnly ? 'type ' : '') +
        '{ ' + name + " } from '@zgr2575/vanta/kit'", declaration, related: signatures.slice(1),
        example, exampleLine, file, docs }
    })
  }
  const query = terms.join(' ').toLowerCase().split(/\s+/).filter(Boolean)
  const results = {}
  for (const item of available) {
    if (!query.length && item.typeOnly) continue
    const text = [item.name, item.category, item.summary, item.note, item.declaration].join(' ').toLowerCase()
    if (!query.every(term => text.includes(term))) continue
    const hits = results[item.category] ??= []
    const label = item.summary || compact(item.declaration)
    const summary = label.length > 140 ? label.slice(0, 137) + '...' : label
    hits.push({ name: item.name, kind: item.kind, summary })
  }
  return { results, usage }
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    category: { type: 'string' }, show: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.show && positionals.length) throw new Error(usage)
  console.log(values.help ? usage : JSON.stringify(search(values, positionals), null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
