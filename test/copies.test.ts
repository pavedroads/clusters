import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { root, text } from './files.ts'

test('nobody changed a file that belongs to another repository', () => {
  const lines = text('COPIES').split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split(/\s+/))
  assert.ok(lines.length > 0)
  for (const [path, source, , sum] of lines) assert.equal(createHash('sha256').update(readFileSync(root + path)).digest('hex'), sum, `${path} belongs to ${source}. Change it there`)
})
