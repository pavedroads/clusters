import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parse } from 'yaml'
import { programs } from '../words.js'
import { root, text } from './files.ts'

test('nobody changed a file that belongs to another repository', () => {
  const lines = text('COPIES').split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split(/\s+/))
  assert.ok(lines.length > 0)
  for (const [path, source, , sum] of lines) assert.equal(createHash('sha256').update(readFileSync(root + path)).digest('hex'), sum, `${path} belongs to ${source}. Change it there`)
})

test('the words that the last check and the filler share with everybody are those of the version in package.json', () => {
  assert.equal(text('words.js'), readFileSync(`${root}node_modules/@pavedroads/specs/words.js`, 'utf8'), 'copy words.js again, and write its commit and its sum into COPIES')
  const pinned = JSON.parse(text('package.json')).devDependencies['@pavedroads/specs'].split('#')[1]
  assert.ok(pinned.startsWith(/^words\.js\s+company-specs\/words\.js\s+([0-9a-f]{7,40})\s/m.exec(text('COPIES'))![1]!), 'COPIES names another commit than package.json')
})

test('no app can be called like a program that this repository makes', () => {
  const made = Object.keys(parse(text('tool.yaml')).images)
  assert.ok(made.length > 8)
  assert.deepEqual(made.filter(name => !(programs as readonly string[]).includes(name)), [], 'an app of this name would lie in its place in our store. First write it into `programs`, in words.js of company-specs')
})
