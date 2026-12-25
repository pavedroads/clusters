// The link from the platform into the other two clusters: whoever holds the platform can bring apps there, and reads nothing that is secret.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { files, objects, text } from './files.ts'

const AGENT = 'cluster-agent-dataplane'
const all = files.filter(file => /^link\/.*\.yaml$/.test(file.path) && !/^link\/values-/.test(file.path)).flatMap(objects)
const roles = all.filter(one => /RoleBinding$/.test(one.kind) && one.subjects.some((who: any) => who.name === AGENT)).map(one => all.find(role => role.kind === one.roleRef.kind && role.metadata.name === one.roleRef.name))
const may = (verb: string, group: string, resource: string) => roles.some(role => role.rules.some((rule: any) =>
  [verb, '*'].some(it => rule.verbs.includes(it)) && [group, '*'].some(it => rule.apiGroups.includes(it)) && [resource, '*', `*/${resource.split('/')[1]}`].some(it => rule.resources.includes(it))))

test('the link has our own role, and not the wide one that the engine comes with', () => {
  assert.match(text('settings.env'), /^NARROW_LINK=yes\b/m)
  assert.equal(objects(files.find(file => file.path === 'link/values-narrow.yaml')!)[0].clusterAgent.rbac.create, false)
  assert.ok(roles.length >= 2 && roles.every(Boolean))
})

test('it reads no secret and no line of a log, opens no shell, starts nothing without a release, and gives no right', () => {
  for (const verb of ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete']) {
    for (const what of ['secrets', 'pods/log', 'pods/exec', 'pods/attach', 'pods/portforward', 'pods/proxy', 'pods/ephemeralcontainers', 'services/proxy', 'nodes/proxy', 'serviceaccounts/token']) assert.ok(!may(verb, '', what), `${verb} ${what}`)
    if (!['get', 'list', 'watch'].includes(verb)) {
      assert.ok(!may(verb, '', 'pods'), `${verb} pods`)
      for (const what of ['roles', 'rolebindings', 'clusterroles', 'clusterrolebindings']) assert.ok(!may(verb, 'rbac.authorization.k8s.io', what), `${verb} ${what}`)
      for (const what of ['validatingadmissionpolicies', 'validatingadmissionpolicybindings']) assert.ok(!may(verb, 'admissionregistration.k8s.io', what), `${verb} ${what}`)
    }
  }
  for (const { rules } of roles) for (const { verbs } of rules) for (const verb of ['*', 'escalate', 'bind', 'impersonate']) assert.ok(!verbs.includes(verb), verb)
})

test('./check asks the running clusters for the right things: "can-i get pods/log" would ask for a pod with the name "log", and say yes', () => {
  const asked = [...text('check').matchAll(/for what in (.*?); do/g)].flatMap(hit => [...hit[1]!.matchAll(/"([^"]+)"/g)].map(it => it[1]!))
  assert.ok(asked.length > 5)
  for (const what of asked) assert.ok(!what.includes('/'), what)
})

test('in production it ends programs, and never data: no room of an app, no database, no copy, no volume', () => {
  const file = files.find(file => file.path === 'link/data-stays.yaml')!, [rule, binding] = objects(file)
  const kept = rule.spec.matchConstraints.resourceRules.filter((it: any) => it.operations.includes('DELETE')).flatMap((it: any) => it.resources.map((what: string) => `${it.apiGroups[0]}/${what}`))
  const data = ['/namespaces', '/persistentvolumeclaims', 'postgresql.cnpg.io/clusters', 'postgresql.cnpg.io/backups', 'postgresql.cnpg.io/scheduledbackups', 'barmancloud.cnpg.io/objectstores']
  for (const what of data) { const [group, name] = what.split('/') as [string, string]; assert.ok(may('delete', group, name), `${what}: the role does not even allow it, so it can leave this list`); assert.ok(kept.includes(what), what) }
  assert.deepEqual(binding.spec.validationActions, ['Deny'])
  assert.match(text('steps/planes.sh'), /= production \]; then .*link\/data-stays\.yaml/)
})

test('and still brings an app', () => {
  for (const [group, what] of [['', 'namespaces'], ['apps', 'deployments'], ['batch', 'cronjobs'], ['external-secrets.io', 'externalsecrets'], ['cilium.io', 'ciliumnetworkpolicies'], ['postgresql.cnpg.io', 'clusters']] as const) assert.ok(may('patch', group, what), what)
})
