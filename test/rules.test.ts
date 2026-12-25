// The rules of the last check, filled in for each cluster. Whether they refuse the right things shows only in a real cluster: rules/test, rules/up try.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseAllDocuments } from 'yaml'
import { lines, ours, render, security, type Values } from '../rules/render.ts'
import { every, files, objects, text } from './files.ts'

const programs = files.filter(file => /^(programs|sign-in|link)\/[^/]*\.yaml$/.test(file.path) && file.text.startsWith('# clusters: ')).map(file => file.text)
const templates = new URL('../rules/templates/', import.meta.url), key = text('rules/trust/permit.pub'), root = text('rules/trust/trusted_root.json')
const values = (cluster: string): Values => {
  const own = JSON.parse(text(`rules/${cluster}.json`)) as Values, mine = ours(programs, cluster, own.start)
  return { ...own, ...security(text('rules/security/build-versions.yaml'), text('rules/security/blocked.yaml')), startImages: [...lines(text(`rules/start-images/${cluster}.txt`)), ...mine.startImages], named: [...lines(text(`rules/named/${cluster}.txt`)), ...mine.named] }
}
const digest = (program: string) => /@(sha256:[0-9a-f]{64})/.exec(text(`programs/${program}.yaml`))![1]!

for (const cluster of ['platform', 'nonprod', 'production']) test(`${cluster}: every rule can be filled in, and refuses instead of warning`, () => {
  for (const name of readdirSync(templates)) {
    const rule = render(readFileSync(new URL(name, templates), 'utf8'), values(cluster), root, key)
    assert.doesNotMatch(rule, /\{\{/, name)
    for (const one of parseAllDocuments(rule)) {
      assert.deepEqual(one.errors, [], name)
      const { kind, spec } = one.toJS()
      if (kind !== 'ValidatingAdmissionPolicyBinding') assert.equal(spec.failurePolicy, 'Fail', `${name}: while the check is silent, nothing starts`)
      if (spec.validationActions) assert.deepEqual(spec.validationActions, ['Deny'], name)
    }
  }
})

test('a program of ours needs no second line: its file says where it starts, and by which digest', () => {
  assert.ok(values('platform').startImages.some(image => image.endsWith(digest('pave-api'))))
  assert.ok(values('platform').startImages.some(image => image.startsWith('store.pavedroads.internal/pavedroads/people@')), 'who has an account is decided by a program that stands in sign-in')
  assert.ok(values('platform').startImages.some(image => /^\S+\/pavedroads\/portal:\S+@sha256:[0-9a-f]{64}$/.test(image)), 'the portal is a part of the chart of OpenRiti')
  assert.ok(values('production').startImages.some(image => image.endsWith(digest('letterbox-production'))))
  assert.ok(!values('production').startImages.some(image => image.endsWith(digest('pave-api'))), 'only in its own cluster')
  for (const beside of ['outward', 'by-hand']) assert.ok(values('production').named.includes(digest(beside)), `${beside} stands beside the apps, so its digest is named`)
})

test('a program of ours is asked for the record of our shared build wherever it stands, also where the cluster itself starts', () => {
  const rule = (name: string, cluster: string) => parseAllDocuments(render(readFileSync(new URL(name, templates), 'utf8'), values(cluster), root, key))[0]!.toJS().spec
  const holds = (spec: any, space: string): boolean => spec.matchConstraints.namespaceSelector.matchExpressions.every((one: any) => one.operator === 'In' ? one.values.includes(space) : !one.values.includes(space))
  let looked = 0
  for (const cluster of ['platform', 'nonprod', 'production']) for (const text of programs) {
    if (!/^# clusters: (.+)$/m.exec(text)![1]!.split(' ').includes(cluster)) continue
    for (const one of text.split(/^---$/m)) {
      const space = /^(?:metadata: *\{.*\b| {2})namespace: *([a-z0-9-]+)/m.exec(one)?.[1]
      if (!space || !/^ *(?:- )?image: *\S*\/pavedroads\/(?!images\/)/m.test(one)) continue
      const asked = ['sec-01-ours.yaml', 'sec-01-tools.yaml'].filter(name => holds(rule(name, cluster), space))
      assert.equal(asked.length, 1, `${cluster}: a program of ours in ${space} is asked by ${asked.length} rules`)
      for (const { cosign: { keyless: { identities: [who], additionalExtensions: from } } } of rule(asked[0]!, cluster).attestors) {
        assert.match(who.subjectRegExp, /\/workflows\/tool\\\.yml@refs\/tags\//)
        assert.equal(from.sourceRepositoryRef, 'refs/heads/main', 'made from main, and from no other branch')
      }
      looked++
    }
  }
  assert.ok(looked > 12)
  // A database, or OpenBao, has to start before this check can answer. So Kubernetes asks Kyverno only about a pod with a program of ours.
  assert.match(rule('sec-01-ours.yaml', 'platform').matchConditions[0].expression, /exists\(c, c\.image\.contains\('\/pavedroads\/'\) && !c\.image\.contains\('\/pavedroads\/images\/'\)\)$/)
})

test('nobody scales the last check to nothing: without a copy Kyverno takes its own hooks away', () => {
  const { metadata, spec } = parseAllDocuments(readFileSync(new URL('vap-itself.yaml', templates), 'utf8'))[0]!.toJS(), [rule] = spec.matchConstraints.resourceRules
  assert.equal(metadata.name, 'sec-01-itself')
  assert.deepEqual([rule.resources, rule.operations, rule.resourceNames], [['deployments', 'deployments/scale'], ['UPDATE', 'DELETE'], ['kyverno-admission-controller']])
  assert.match(spec.validations[0].expression, /orValue\(0\) > 0$/, 'a number that is left out is a zero')
})

test('every image that a file starts where the clusters themselves start is on the list of its cluster', () => {
  let looked = 0
  for (const file of files.filter(file => /\.ya?ml$/.test(file.path) && !/^(rules|machine|\.github)\/|\/check\/|\/test\//.test(file.path))) for (const one of objects(file)) {
    const programs = [...every(one, 'containers'), ...every(one, 'initContainers')].flat().filter(it => typeof it?.image === 'string')
    for (const cluster of programs.length ? ['platform', 'nonprod', 'production'] : []) {
      const { start, startImages } = values(cluster), said = /^# clusters: (.+)$/m.exec(file.text)?.[1]?.split(' ')
      if (!start.includes(one.metadata?.namespace) || said && !said.includes(cluster)) continue
      for (const { image } of programs) { looked++; assert.ok(startImages.includes(image), `${file.path}: ${image} is not on the list of ${cluster}. Does the file say "# clusters: ${cluster}" in its first line?`) }
    }
  }
  assert.ok(looked > 8)
})

test('a program of ours without a digest is refused', () => {
  const file = (image: string) => `# clusters: production\nkind: Deployment\nmetadata:\n  name: x\n  namespace: openbao\nspec:\n  image: ${image}\n`
  assert.throws(() => ours([file('ghcr.io/pavedroads/letterbox:1.0.0')], 'production', ['openbao']), /named by its digest/)
  assert.deepEqual(ours([file(`ghcr.io/pavedroads/letterbox@sha256:${'0'.repeat(64)}`)], 'platform', ['openbao']), { startImages: [], named: [] })
})

test('between a new list and the new program the older one can still start again. Nothing else gets onto the list by running', () => {
  const at = (name: string, n: number) => `store.pavedroads.internal/pavedroads/${name}@sha256:${String(n).repeat(64)}`
  const file = (name: string, space: string) => `# clusters: production\nkind: Deployment\nmetadata:\n  name: x\n  namespace: ${space}\nspec:\n  image: ${at(name, 2)}\n`
  const running = [`openbao ${at('letterbox', 1)}`, `outward ${at('outward', 1)}`, `outward ${at('outward', 2)}`,
    `openbao ${at('images/openbao', 1)}`, `openbao ghcr.io/somebody/letterbox@sha256:${'3'.repeat(64)}`, 'openbao store.pavedroads.internal/pavedroads/letterbox:latest', `dp-payments ${at('payments', 1)}`, `dp-payments ${at('letterbox', 3)}`]
  assert.deepEqual(ours([file('letterbox', 'openbao'), file('outward', 'outward')], 'production', ['openbao'], running),
    { startImages: [at('letterbox', 2), at('letterbox', 1)], named: [2, 1].map(n => `sha256:${String(n).repeat(64)}`) })
  const portal = '# clusters: platform\nbackstage:\n  image:\n    repository: store.pavedroads.internal/pavedroads/portal\n    tag: bbbbbbb@sha256:' + '2'.repeat(64) + '\n', older = `store.pavedroads.internal/pavedroads/portal:aaaaaaa@sha256:${'1'.repeat(64)}`
  assert.ok(ours([portal], 'platform', ['openriti-control-plane'], [`openriti-control-plane ${older}`]).startImages.includes(older), 'the portal, whose file names no namespace')
})

test('the door for looks knows the same tool and the same key as the last check', () => {
  const door = text('programs/look-door.yaml'), tools = [...door.matchAll(/\S+\/pavedroads\/look@sha256:[0-9a-f]{64}/g)].map(hit => hit[0].replace(/^["']/, ''))
  for (const cluster of ['nonprod', 'production']) for (const tool of tools) assert.equal(tool, values(cluster).look, `${cluster}: another tool`)
  assert.equal(tools.length, 2)
  assert.equal(/permit\.pub: \|\n((?: {4}.*\n)+)/.exec(door)![1]!.replace(/^ {4}/gm, ''), key.trimEnd() + '\n')
  const role = parseAllDocuments(door).map(one => one.toJS()).find(one => one.kind === 'ClusterRole')
  assert.deepEqual(role.rules.flatMap((rule: any) => rule.resources.map((what: string) => `${what}: ${rule.verbs.join(', ')}`)), ['namespaces: list', 'pods: get, list', 'pods/ephemeralcontainers: patch', 'pods/attach: get, create'], 'no command in an app, no secret, no lines of an app')
  for (const cluster of ['nonprod', 'production']) { assert.ok(values(cluster).platform.includes('look-door')); assert.ok(values(cluster).named.includes(/look-door@(sha256:[0-9a-f]{64})/.exec(door)![1]!)) }
})

test('a look ends when its yes says so: the tool reads its end from its name, and the last check compares that name with the permit', () => {
  const rule = parseAllDocuments(render(readFileSync(new URL('sec-01-look.yaml', templates), 'utf8'), values('production'), root, key))[0]!.toJS().spec
  assert.match(rule.variables.find((one: any) => one.name === 'names').expression, /\.map\(c, c\.name\)$/)
  assert.ok(rule.validations.some(({ expression }: any) => expression.includes("variables.names.all(n, n == 'look-' + string(int(timestamp(p.end))))")))
  assert.match(text('look-door/door.ts'), /name = `look-\$\{end\}`/, 'the door gives it the same name')
  assert.match(text('programs/look-door.yaml'), /!has\(c\.command\) && !has\(c\.args\) && !has\(c\.env\) && !has\(c\.envFrom\) && !has\(c\.volumeMounts\)/, 'and starts it as it is')
})
