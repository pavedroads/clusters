// One address for everything. Many files can't read a setting, so they carry it, and this looks whether they all carry the same.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { address, addresses, namespaces } from '@pavedroads/specs/words'
import { files, text } from './files.ts'

const setting = (name: string) => new RegExp(`^${name}=(\\S+)`, 'm').exec(text('settings.env'))?.[1]
const host = address.split(':')[0]!, port = address.split(':')[1]!
/** "<app>.staging" answers for every app. A dot in front means "ends in", as the door writes it. */
const known = (name: string): boolean => Object.keys(addresses).some(one => new RegExp(`^${one.replace('<app>', '[^.]*')}$`).test(name))
/** Names of the door itself, which no page has. */
const ofTheDoor = ['door', 'nobody', '$1', '*.*', 'staff.development', 'staff.staging', 'staff.production', '.development', '.staging', '.production', '.staff.development', '.staff.staging', '.staff.production']

test('the setting is the address of all repositories', () => assert.equal(`${setting('ADDRESS')}:${setting('PORT')}`, address))

test('every name in our files is one of the list', () => {
  const strange: string[] = []
  for (const { path, text } of files) {
    for (const [, front = ''] of text.matchAll(new RegExp(`(?<![\\w-])((?:\\$\\{[^}]*\\}|[\\w<>*$-]|\\.)*?)\\.?${host.replaceAll('.', '\\.')}`, 'g'))) {
      const name = front.replace(/^\$\{[^}]*\}\.\$\{[^}]*\}$/, 'refunds.staging')
      if (name && !known(name) && !ofTheDoor.includes(name)) strange.push(`${path}: ${front}.${host}`)
    }
  }
  assert.deepEqual(strange, [])
})

test('every port behind our name is the one of the door', () => {
  const others = files.filter(file => !file.path.startsWith('sign-in/')).flatMap(({ path, text }) => [...text.matchAll(new RegExp(`${host.replaceAll('.', '\\.')}:(\\d+)`, 'g'))].filter(hit => hit[1] !== port && hit[1] !== '53').map(hit => `${path}: ${hit[0]}`))
  assert.deepEqual(others, [])
})

test('the route tells the sign-in under which name and port people reach it', () => {
  const [value] = /(?<=name: X-Forwarded-Host, value: ")[^"]+/.exec(text('sign-in/20-keycloak.yaml')) ?? []
  assert.equal(value, `login.${address}`)
})

test('the door sends every name of the list to its place', () => {
  const door = text('door/haproxy.cfg')
  for (const [name, { to }] of Object.entries(addresses)) {
    const written = name.startsWith('<app>') ? `${name.slice(5)}.${host}` : name ? `${name}.${host}` : host
    if (to !== 'door') assert.ok(door.includes(written), `the door does not know ${written}`)
  }
})

test('the last check knows the same namespaces as all other repositories', () => {
  for (const [cluster, ours] of Object.entries(namespaces)) {
    const settings = JSON.parse(text(`rules/${cluster}.json`)) as { start: string[], platform: string[] }
    assert.deepEqual([...settings.start, ...settings.platform].sort(), [...ours].sort(), cluster)
  }
})
