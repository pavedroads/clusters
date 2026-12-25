// machine/: the two virtual machines and the walls around them, as far as a file can show it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { read } from '../check-sizes.ts'
import { text } from './files.ts'
import { parse } from 'yaml'

const compose = parse(text('machine/compose.yaml'), { merge: true }) as { services: Record<string, any> }

test('the machine of the clusters has the memory that sizes.list shares out', () => {
  assert.equal(Number(compose.services.clusters.environment.MEMORY), read(text('sizes.list')).limit)
})

test('One door, on the computer itself: no port is open to another computer', () => {
  const ports = Object.values(compose.services).flatMap(one => one.ports ?? []) as string[]
  assert.ok(ports.length > 0)
  for (const port of ports) assert.match(port, /^(127\.0\.0\.1|\[::1\]):/)
})

test('no container of ours has more rights than it needs, or sees a file of the computer that it could change', () => {
  for (const [name, one] of Object.entries(compose.services)) {
    assert.notEqual(one.privileged, true, name)
    assert.deepEqual(one.cap_drop, ['ALL'], name)
    assert.equal(one.read_only, true, name)
    assert.ok((one.security_opt ?? []).includes('no-new-privileges:true'), name)
    for (const volume of (one.volumes ?? []) as string[]) if (/^[./~$]/.test(volume)) assert.match(volume, /:ro$/, `${name}: ${volume}`)
  }
})
