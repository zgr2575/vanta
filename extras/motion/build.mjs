import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const cwd = import.meta.dirname
const options = { cwd, stdio: 'inherit' }
const object = process.platform === 'win32' ? 'build/tracks.obj' : 'build/tracks.o'
mkdirSync(join(cwd, 'build'), { recursive: true })
execFileSync(process.env.RUSTC || 'rustc', [
  '--edition=2021', '--crate-type=lib', '--emit=obj', '-C', 'panic=abort',
  '-C', 'relocation-model=pic', '-O', 'motion.rs', '-o', object,
], options)
const gyp = process.env.npm_config_node_gyp ??
  join(dirname(process.execPath), 'node_modules/npm/node_modules/node-gyp/bin/node-gyp.js')
if (existsSync(gyp)) execFileSync(process.execPath, [gyp, 'configure', 'build'], options)
else execFileSync('node-gyp', ['configure', 'build'], options)
execFileSync(process.execPath, ['--test', 'test.mjs'], options)
