// What the sign-in is set to, where a promise to people hangs on it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'yaml'
import { whatOrgSays } from '../sign-in/people/org.ts'
import { objects, text } from './files.ts'

const realm = JSON.parse(text('sign-in/pavedroads-realm.json'))

// The promise: "No line any more, no access within five minutes." `people` closes an account within one minute, and a pass that somebody still holds ends by itself.
test('whoever leaves opens no door after five minutes, because no pass lives longer than four', () => {
  const own = realm.clients.filter((client: any) => client.attributes?.['access.token.lifespan'] !== undefined).map((client: any) => [client.clientId, Number(client.attributes['access.token.lifespan'])])
  assert.ok(own.length >= 5)
  assert.deepEqual([['whoever has no value of its own', realm.accessTokenLifespan], ...own].filter(([, seconds]) => !(seconds > 0 && seconds <= 240)), [])
  // This way in gives passes that live by another clock, so nobody has it.
  assert.deepEqual(realm.clients.filter((client: any) => client.implicitFlowEnabled).map((client: any) => client.clientId), [])
})

// "Who can do what": engineers and approvers read the lines of the apps of their team, and whoever is on call those of every app. Pave says so, and OpenRiti has a page and an API of its own.
test('OpenRiti shows the lines of an app to who works on it and to whoever is on call, and not to Product', () => {
  const all = objects({ path: 'sign-in/openriti-rights.yaml', text: text('sign-in/openriti-rights.yaml') }), bound = all.filter(one => one.kind === 'ClusterAuthzRoleBinding').map(one => one.spec)
  const lines = all.filter(one => one.kind === 'ClusterAuthzRole' && one.spec.actions.some((act: string) => ['*', 'logs:*', 'logs:view'].includes(act))).map(one => one.metadata.name)
  const org = new Map([['accounts.yaml', '{}'], ['rota.yaml', '2026-12-21: {first: whoever-is-called, second: somebody-else}'],
    ['teams/settlement.yaml', 'name: settlement\ninvented: true\nmembers: {whoever-is-called: product}'],
    ['teams/checkout.yaml', 'name: checkout\ninvented: true\nmembers: {an-engineer: engineer, an-approver: approver, for-product: product, somebody-else: product}']])
  const { people } = whatOrgSays(org, parse, new Date('2026-12-25T00:00:00Z'))
  const reads = (who: string) => [...new Set(bound.filter(one => one.entitlement.claim === 'groups' && people.get(who)!.groups.includes(one.entitlement.value)).flatMap(one => one.roleMappings).filter(map => lines.includes(map.roleRef.name)).map(map => map.scope?.project ?? 'every app'))].sort()
  assert.deepEqual([reads('an-engineer'), reads('an-approver')], [['payments', 'refunds'], ['payments', 'refunds']])
  assert.deepEqual([reads('for-product'), reads('somebody-else'), reads('whoever-is-called')], [[], [], ['every app']])
})
