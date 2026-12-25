// In the real cluster, through the real door, gateway and sign-in. try.sh runs it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jar, open } from '../../sign-in/check/sign-in-as.ts'
import { browser, openAs } from './open-as.ts'

const team = 'http://practice-team.staff.development.pavedroads.localhost:7080', staff = 'http://practice-staff.staff.development.pavedroads.localhost:7080', two = 'http://practice-two.staff.development.pavedroads.localhost:7080', everybody = 'http://practice-public.development.pavedroads.localhost:7080'
const reads = (page: { text: string }) => /<p id="who">([^<]*)/.exec(page.text)?.[1]

test('without a sign-in a browser goes to the sign-in, and a program reads a sentence', async () => {
  jar.clear()
  const page = await open(team, undefined, browser)
  assert.equal(page.status, 303)
  assert.match(page.to!, /^http:\/\/login\.pavedroads\.localhost:7080\/realms\/pavedroads\//)
  const program = await open(team)
  assert.equal(program.status, 401)
  assert.match(JSON.parse(program.text).message, /^Sign in first/)
})

test('a name from outside counts for nothing at both gateways', async () => {
  jar.clear()
  assert.equal((await open(team, undefined, { 'x-pavedroads-person': 'chloe-dubois' })).status, 401)
  assert.equal(reads(await open(everybody, undefined, { 'x-pavedroads-person': 'chloe-dubois' })), 'nobody')
})

test('Chloe opens the page of Settlement, and the app reads who is there', async () => {
  jar.clear()
  const page = await openAs('chloe-dubois', `${team}/days?day=2026-12-25`)
  assert.deepEqual([page.status, reads(page), page.at], [200, 'chloe-dubois', `${team}/days?day=2026-12-25`])
  assert.equal(reads(await openAs('chloe-dubois', staff)), 'chloe-dubois', 'and a page for all of ours, without a second sign-in')
})

test('Leila from Checkout does not, reads who may, and stays Leila whatever she sends', async () => {
  jar.clear()
  const page = await openAs('leila-haddad', team)
  assert.equal(page.status, 403)
  assert.match(page.text, /This page is for Settlement/)
  assert.equal(reads(await openAs('leila-haddad', staff)), 'leila-haddad')
  // She is signed in now, and calls herself Chloe. The gateway writes the true name over it.
  assert.equal(reads(await open(staff, undefined, { ...browser, 'x-pavedroads-person': 'chloe-dubois' })), 'leila-haddad')
  assert.equal(reads(await open(staff, undefined, { ...browser, 'x-pavedroads-person': ['chloe-dubois', 'marta-nowak'] as any })), 'leila-haddad')
})

test('a page for Checkout and Settlement opens for both, and for nobody else', async () => {
  for (const who of ['leila-haddad', 'chloe-dubois']) { jar.clear(); assert.equal(reads(await openAs(who, two)), who) }
  jar.clear()
  const page = await openAs('ines-carvalho', two)
  assert.equal(page.status, 403)
  assert.match(page.text, /This page is for Checkout and Settlement/)
})
