import { writeFileSync } from 'node:fs'
import { Ajv } from 'ajv'
import standalone from 'ajv/dist/standalone/index.js'
import schema from '../src/project.schema.json' with { type: 'json' }

// Compile once for the package so short CLI jobs don't start a schema compiler.
const ajv = new Ajv({ ownProperties: true, code: { source: true, lines: true } })
const code = standalone(ajv, ajv.compile(schema))
if (code.includes('require(')) throw new Error('The generated validator needs a runtime dependency')
writeFileSync(new URL('../dist/src/validate.cjs', import.meta.url), code)
