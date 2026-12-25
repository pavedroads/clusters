// The place where the tasks of our agents run: what its file promises. Whether the walls hold shows only in the cluster: agents/check.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { every, files, objects, text } from './files.ts'

const all = objects(files.find(file => file.path === 'programs/agents.yaml')!), of = (kind: string, name?: string) => all.filter(one => one.kind === kind && (!name || one.metadata.name === name))
const door = (namespace: string, name: string) => ({ to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': namespace } }, podSelector: { matchLabels: { 'app.kubernetes.io/name': name } } }], ports: [{ port: 8080, protocol: 'TCP' }] })

test('A package that steals finds two doors, Pave and the model, and no name server', () => {
  const [{ spec }] = of('NetworkPolicy', 'two-doors')
  assert.deepEqual(spec, { podSelector: {}, policyTypes: ['Ingress', 'Egress'], egress: [door('pave', 'pave-api'), door('agents', 'model-door')] }, 'every pod there, and nobody comes in')
  const form = of('PodTemplate')[0].template.spec
  assert.deepEqual([form.dnsPolicy, form.dnsConfig, form.automountServiceAccountToken], ['None', { nameservers: ['127.0.0.1'] }, false])
  assert.deepEqual(form.initContainers.map((one: any) => one.args), [['walls']], 'and it looks at its walls before each task')
})

test('Nothing lies beside a task that it could take', () => {
  assert.deepEqual([...new Set(all.filter(one => one.metadata.namespace === 'agent-tasks').map(one => one.kind))].sort(), ['NetworkPolicy', 'PodTemplate', 'ResourceQuota', 'Role', 'RoleBinding', 'ServiceAccount'])
  const { volumes, containers } = of('PodTemplate')[0].template.spec
  assert.deepEqual(volumes.flatMap((one: any) => one.projected.sources.map((source: any) => source.serviceAccountToken.audience)), ['http://api.pavedroads.localhost:7080', 'model-door'], 'two passes, each for one door')
  assert.equal(every(containers, 'secretKeyRef').length + every(containers, 'envFrom').length, 0)
})

test('The place starts pods of one form in one namespace, and may do nothing else', () => {
  assert.deepEqual([of('ClusterRole'), of('ClusterRoleBinding')], [[], []])
  assert.deepEqual(of('Role').map(one => [one.metadata.namespace, one.rules]), [['agent-tasks', [{ apiGroups: [''], resources: ['pods'], verbs: ['list', 'create', 'delete'] }, { apiGroups: [''], resources: ['podtemplates'], resourceNames: ['task'], verbs: ['get'] }]]])
  assert.deepEqual(of('RoleBinding').flatMap(one => one.subjects), [{ kind: 'ServiceAccount', name: 'place', namespace: 'agents' }])
  const [{ spec }] = of('ValidatingAdmissionPolicyBinding', 'one-form-of-a-task')
  assert.deepEqual([spec.validationActions, spec.paramRef, spec.matchResources.namespaceSelector.matchLabels], [['Deny'], { name: 'task', namespace: 'agent-tasks', parameterNotFoundAction: 'Deny' }, { 'kubernetes.io/metadata.name': 'agent-tasks' }])
})

test('The place runs once, from an image that our shared build signed, and holds no key', () => {
  const [{ metadata, spec }] = objects(files.find(file => file.path === 'programs/agents-place.yaml')!).filter(one => one.kind === 'Deployment')
  assert.deepEqual([metadata.namespace, spec.replicas, spec.strategy.type, spec.template.spec.serviceAccountName], ['agents', 1, 'Recreate', 'place'], 'two of them would start four tasks')
  assert.equal(every(spec, 'secret').length + every(spec, 'secretKeyRef').length, 0)
})

test('Two tasks at once, and a hard end after 35 minutes', () => {
  assert.equal(of('ResourceQuota')[0].spec.hard.pods, '2')
  const form = of('PodTemplate')[0].template.spec
  assert.deepEqual([form.activeDeadlineSeconds, form.restartPolicy], [35 * 60, 'Never'])
})

test('The key for the model reaches our door to it, and no other program', () => {
  const holders = all.flatMap(one => every(one, 'containers').flat()).filter((one: any) => one.volumeMounts?.some((mount: any) => mount.name === 'headers')).map((one: any) => one.args)
  assert.deepEqual(holders, [['model-door']])
  assert.deepEqual(of('NetworkPolicy', 'tasks-to-model-door')[0].spec.ingress, [{ from: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'agent-tasks' } } }], ports: [{ port: 8080, protocol: 'TCP' }] }], 'only a task may knock')
})

test('On the day there is a key, the page for it is short', () => {
  assert.ok(text('agents/when-there-is-a-key.md').split('\n').filter(line => line && !line.startsWith('#')).length <= 10)
})
