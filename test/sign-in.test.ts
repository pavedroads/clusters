// What the sign-in is set to, where a promise to people hangs on it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { text } from './files.ts'

const realm = JSON.parse(text('sign-in/pavedroads-realm.json'))

// The promise: "No line any more, no access within five minutes." `people` closes an account within one minute, and a pass that somebody still holds ends by itself.
test('whoever leaves opens no door after five minutes, because no pass lives longer than four', () => {
  const own = realm.clients.filter((client: any) => client.attributes?.['access.token.lifespan'] !== undefined).map((client: any) => [client.clientId, Number(client.attributes['access.token.lifespan'])])
  assert.ok(own.length >= 5)
  assert.deepEqual([['whoever has no value of its own', realm.accessTokenLifespan], ...own].filter(([, seconds]) => !(seconds > 0 && seconds <= 240)), [])
  // This way in gives passes that live by another clock, so nobody has it.
  assert.deepEqual(realm.clients.filter((client: any) => client.implicitFlowEnabled).map((client: any) => client.clientId), [])
})
