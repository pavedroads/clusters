// An image that Security blocks starts nowhere. A real Kubernetes of our version answers here: its API alone, in a container without any right, for half a minute.
// The rules are those of programs/blocked.yaml word for word, and the program in blocked/ runs as it does in a cluster. Only Flux is played.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { stringify } from 'yaml'
import { files, objects, root, text } from './files.ts'

const [name, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('docker.io/rancher/k3s:'))!.split(/\s+/)
const skip = spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'Docker is not on this computer'
const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64), box = `clusters-blocked-${process.pid}`
const HEAD = '# Images that start nowhere.\n', LIST = ['-n', 'flux-system', 'configmap', 'blocked']

const kubectl = (args: string[], input?: object | string) => {
  const { status, stdout, stderr } = spawnSync('docker', ['exec', '-i', box, 'kubectl', '--kubeconfig', '/tmp/kubeconfig', ...args], { encoding: 'utf8', input: typeof input === 'object' ? JSON.stringify(input) : input })
  return { ok: status === 0, said: stdout + stderr }
}
const must = (args: string[], input?: object | string): string => { const { ok, said } = kubectl(args, input); assert.ok(ok, said); return said }
const until = async (what: string, is: () => boolean, seconds = 15) => { for (const end = Date.now() + seconds * 1000; !is(); await new Promise(done => setTimeout(done, 200))) assert.ok(Date.now() < end, `not after ${seconds} seconds: ${what}`) }

const image = (letters: string) => `store.pavedroads.internal/pavedroads/payouts@sha256:${letters}`
const pod = (name: string, letters: string, spec: object = {}, namespace = 'payouts') => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name, namespace }, spec: { containers: [{ name: 'main', image: image(letters) }], ...spec } })
const start = (...of: Parameters<typeof pod>) => kubectl(['create', '--dry-run=server', '-f', '-'], pod(...of))
const refused = ({ ok, said }: { ok: boolean, said: string }, words = /SEC-01: Security blocked this image\. Take another version\. Ask why with: pave why R-1093/) => { assert.equal(ok, false, 'it was let in'); assert.match(said, words) }
const lines = (): Record<string, string> => JSON.parse(must(['get', ...LIST, '-o', 'json'])).data ?? {}
const patch = (body: object, ...as: string[]) => kubectl(['patch', ...LIST, '--type', 'merge', ...as, '-p', JSON.stringify(body)])

describe('an image that Security blocks', { skip }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'blocked-'))
  let program: ChildProcess | undefined, said = '', archive = Buffer.alloc(0)
  const flux = createServer((_, answer) => answer.end(archive))
  /** What stands on main from now on. Undefined: GitHub does not answer. */
  const main = (list?: string) => {
    if (list !== undefined) { writeFileSync(join(folder, 'blocked.yaml'), list); archive = execFileSync('tar', ['-czf', '-', '-C', folder, 'blocked.yaml']) }
    const status = list === undefined ? { conditions: [{ type: 'Ready', status: 'False', message: 'unable to clone' }] }
      : { conditions: [{ type: 'Ready', status: 'True', message: 'stored' }], artifact: { url: `http://127.0.0.1:${(flux.address() as AddressInfo).port}/`, digest: `sha256:${createHash('sha256').update(archive).digest('hex')}` } }
    must(['-n', 'flux-system', 'patch', 'gitrepository', 'blocked', '--type', 'merge', '-p', JSON.stringify({ status })])
  }

  before(async () => {
    execFileSync('docker', ['run', '-d', '--rm', '--name', box, '--memory', '1g', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--tmpfs', '/run', '--tmpfs', '/tmp', '--tmpfs', '/var/lib/rancher:exec', '-p', '127.0.0.1:0:6443', `${name}@${digest}`,
      'server', '--disable-agent', '--disable-scheduler', '--disable-cloud-controller', '--disable-kube-proxy', '--disable-network-policy', '--disable-helm-controller', '--disable=coredns,servicelb,traefik,local-storage,metrics-server', '--flannel-backend=none', '--egress-selector-mode=disabled', '--write-kubeconfig=/tmp/kubeconfig'], { stdio: ['ignore', 'ignore', 'inherit'] })
    await until('Kubernetes answers', () => kubectl(['get', '--raw', '/readyz']).ok, 60)
    for (const space of ['flux-system', 'payouts']) { must(['create', 'namespace', space]); await until('the namespace is ready', () => kubectl(['-n', space, 'get', 'serviceaccount', 'default']).ok) }
    must(['apply', '-f', '-'], { apiVersion: 'apiextensions.k8s.io/v1', kind: 'CustomResourceDefinition', metadata: { name: 'gitrepositories.source.toolkit.fluxcd.io' }, spec: { group: 'source.toolkit.fluxcd.io', scope: 'Namespaced', names: { kind: 'GitRepository', plural: 'gitrepositories', singular: 'gitrepository' }, versions: [{ name: 'v1', served: true, storage: true, schema: { openAPIV3Schema: { type: 'object', 'x-kubernetes-preserve-unknown-fields': true } } }] } })
    must(['wait', 'crd/gitrepositories.source.toolkit.fluxcd.io', '--for=condition=Established', '--timeout=30s'])
    const all = objects(files.find(file => file.path === 'programs/blocked.yaml')!).filter(one => !['Deployment', 'PodMonitor'].includes(one.kind))
    must(['apply', '--server-side', '-f', '-'], { apiVersion: 'v1', kind: 'List', items: all })
    await until('the rule about the list holds', () => !kubectl(['delete', ...LIST, '--dry-run=server']).ok)
    await new Promise<void>(done => flux.listen(0, '127.0.0.1', done))
    main(HEAD)
    writeFileSync(join(folder, 'pass'), must(['-n', 'flux-system', 'create', 'token', 'blocked']), { mode: 0o600 })
    writeFileSync(join(folder, 'ca.crt'), execFileSync('docker', ['exec', box, 'cat', '/var/lib/rancher/k3s/server/tls/server-ca.crt']))
    const port = execFileSync('docker', ['port', box, '6443'], { encoding: 'utf8' }).trim().split(':').pop()
    program = spawn(process.execPath, [`${root}blocked/main.ts`], { env: { PATH: process.env.PATH, KUBERNETES: `https://127.0.0.1:${port}`, PASS_FILE: join(folder, 'pass'), NODE_EXTRA_CA_CERTS: join(folder, 'ca.crt'), EVERY_MS: '300', PORT: '0' } })
    for (const stream of [program.stdout, program.stderr]) stream!.on('data', data => { said += data })
    await until('the program has read the list', () => said.includes('the list is as it stands on main')).catch(error => { throw new Error(`${error.message}. It said: ${said}`) })
  })
  after(() => { program?.kill(); flux.close(); spawnSync('docker', ['rm', '-f', '-v', box]); rmSync(folder, { recursive: true }) })

  test('Daniel blocks an image: a few seconds after his line stands on main no cluster starts it, and what runs goes on', async () => {
    must(['create', '-f', '-'], pod('payouts-api-6b9f7c5d8-abcde', A))
    main(`${HEAD}- sha256:${A} # R-1093\n`)
    await until('the image is refused', () => !start('again', A).ok)
    refused(start('again', A))
    assert.ok(start('other', B).ok, 'another version starts')
    must(['-n', 'payouts', 'label', 'pod', 'payouts-api-6b9f7c5d8-abcde', 'seen=yes'])      // it runs, it can be changed, and it can end
    await until('Security hears that it still runs', () => said.includes(`payouts/payouts-api-6b9f7c5d8-abcde runs a blocked image: sha256:${A} (R-1093)`))
    must(['-n', 'payouts', 'delete', 'pod', 'payouts-api-6b9f7c5d8-abcde', '--wait=false'])
  })

  test('blocked/ask says which cluster refuses an image, and who runs it now', () => {
    must(['create', '-f', '-'], pod('payouts-api-6b9f7c5d8-fghij', B))
    const play = (tool: string, says: string) => writeFileSync(join(folder, tool), `#!/usr/bin/env bash\n${says}\n`, { mode: 0o755 })
    // Two of the three clusters are the one that answers here. The third one is silent when it is told so.
    play('kubectl', `context=$2; shift 2\n[ "$context" != "$SILENT" ] || { echo "Unable to connect to the server: dial tcp: i/o timeout" >&2; exit 1; }\nexec docker exec -i ${box} kubectl --kubeconfig /tmp/kubeconfig "$@"`)
    const ask = (letters: string, silent = '') => { const { status, stdout } = spawnSync('bash', [`${root}blocked/ask`, `sha256:${letters}`], { encoding: 'utf8', env: { ...process.env, SILENT: silent, PATH: `${folder}:${process.env.PATH}` } }); return [status, stdout.trim().split('\n')] }
    const each = (says: string[]): string[] => ['platform', 'nonprod', 'production'].flatMap(cluster => says.map((line, n) => n ? line : `${cluster}: ${line}`))
    assert.deepEqual(ask(A), [0, each(['refuses it. Ask why with: pave why R-1093'])])
    assert.deepEqual(ask(B), [1, each(['it is not blocked here', '  runs: payouts/payouts-api-6b9f7c5d8-fghij'])])
    assert.deepEqual(ask(A, 'k3d-nonprod'), [1, ['platform: refuses it. Ask why with: pave why R-1093', 'nonprod: does not answer, so nobody knows', '  who runs it can\'t be seen', 'production: refuses it. Ask why with: pave why R-1093']])
    assert.deepEqual(ask('latest'), [2, ['Say which image: blocked/ask sha256:<64 letters>']])
    must(['-n', 'payouts', 'delete', 'pod', 'payouts-api-6b9f7c5d8-fghij', '--wait=false'])
  })

  test('it starts in no namespace, below no tag, and not beside another program', () => {
    for (const space of ['kube-system', 'flux-system', 'default']) refused(start('x', A, {}, space))
    refused(start('x', B, { containers: [{ name: 'main', image: `docker.io/library/anything:1.0@sha256:${A}` }] }))
    refused(start('x', B, { initContainers: [{ name: 'first', image: image(A) }] }))
    refused(start('x', B, { volumes: [{ name: 'files', image: { reference: image(A) } }] }))
    must(['create', '-f', '-'], pod('runs', B))
    refused(kubectl(['-n', 'payouts', 'patch', 'pod', 'runs', '--subresource=ephemeralcontainers', '--type=strategic', '-p', JSON.stringify({ spec: { ephemeralContainers: [{ name: 'look', image: image(A), targetContainerName: 'main' }] } })]))
    refused(kubectl(['-n', 'payouts', 'patch', 'pod', 'runs', '--type=strategic', '-p', JSON.stringify({ spec: { containers: [{ name: 'main', image: image(A) }] } })]))
  })

  test('a list that can not be fetched, is broken, empty or shorter takes nothing away, and the program says so', async () => {
    for (const [list, words] of [[undefined, 'not-fetched: Flux did not fetch it: unable to clone'], [`${HEAD}- sha256:${C.slice(9)} # R-1101\n`, 'not-readable: line 2'], ['', 'not-readable: the file is empty'], [HEAD, `only-here: gone from main, and still blocked here: sha256:${A}`]] as const) {
      main(list)
      await until(words, () => said.includes(words))
      assert.deepEqual(lines(), { [A]: 'R-1093' }, words)
      refused(start('x', A))
    }
    main(`${HEAD}- sha256:${C} # R-1110\n`)
    await until('a shorter list still brings what is new', () => C in lines())
    assert.deepEqual(lines(), { [A]: 'R-1093', [C]: 'R-1110' })
  })

  test('nobody takes a line back but the administrator of the cluster, who names it', () => {
    const goes = { data: { [A]: null } }, program = ['--as=system:serviceaccount:flux-system:blocked'], word = /Two people take it out of security-guardrails first, then: blocked\/lift/
    refused(patch(goes), word)
    refused(patch(goes, ...program), word)
    refused(patch({ ...goes, metadata: { annotations: { 'pavedroads.dev/lifts': A } } }, ...program), word)
    refused(patch({ ...goes, metadata: { annotations: { 'pavedroads.dev/lifts': C } } }), word)
    refused(patch({ data: { [A]: null, [C]: null }, metadata: { annotations: { 'pavedroads.dev/lifts': A } } }), word)
    refused(kubectl(['delete', ...LIST]), /The list of blocked images stays/)
    refused(patch({ data: { everything: 'R-1' } }), /is the 64 letters of an image/)
    const { ok, said } = patch({ ...goes, metadata: { annotations: { 'pavedroads.dev/lifts': A } } })
    assert.ok(ok, said)
    assert.deepEqual(lines(), { [C]: 'R-1110' })
  })

  test('Pave and GitHub are down, and Security blocks an image by hand: it counts at once, also when one cluster is silent', async () => {
    const letters = 'e'.repeat(64), add = (silent: string, ...words: string[]) => { const { status, stdout } = spawnSync('bash', [`${root}blocked/add`, ...words], { encoding: 'utf8', env: { ...process.env, SILENT: silent, PATH: `${folder}:${process.env.PATH}` } }); return { status, said: stdout.trim().split('\n') } }
    assert.ok(start('by-hand', letters).ok)
    for (const wrong of [[], ['latest'], [`sha256:${letters}`, 'because']]) assert.equal(add('', ...wrong).status, 2)
    const { status, said } = add('k3d-nonprod', `sha256:${letters}`, 'R-1120')
    assert.deepEqual(said.slice(0, 3), ['platform: starts it no more', 'nonprod: NOT blocked here. Run this again when it answers', 'production: starts it no more'])
    assert.deepEqual([status, said.at(-1)], [1, `- sha256:${letters} # R-1120`], 'somebody runs it again for the silent one, and brings this line to security-guardrails')
    await until('the image is refused', () => !start('by-hand', letters).ok, 3)
    refused(start('by-hand', letters), /Ask why with: pave why R-1120/)
    assert.equal(add('', `sha256:${letters}`, 'R-1120').status, 0, 'the same line once more harms nothing')
  })

  test('without its list a cluster starts nothing, so a lost list is never an open door', async () => {
    must(['delete', 'validatingadmissionpolicybinding', 'sec-01-blocked-list'])      // an attacker with every right
    await until('the list is gone', () => kubectl(['delete', ...LIST]).ok)
    await until('nothing starts', () => !start('x', B).ok)
    assert.match(start('x', B).said, /no params found/)
  })
})

test('the program may read one list, add to it, see which images run, and nothing else', () => {
  const roles = objects(files.find(file => file.path === 'programs/blocked.yaml')!).filter(one => /Role$/.test(one.kind)).map(one => [one.kind, one.rules])
  assert.deepEqual(roles, [
    ['Role', [{ apiGroups: ['source.toolkit.fluxcd.io'], resources: ['gitrepositories'], resourceNames: ['blocked'], verbs: ['get'] }, { apiGroups: [''], resources: ['configmaps'], resourceNames: ['blocked'], verbs: ['get', 'patch'] }]],
    ['ClusterRole', [{ apiGroups: [''], resources: ['pods'], verbs: ['list'] }]]
  ])
})

test('a line is taken back by hand only, and only when it is gone from main', () => {
  const folder = mkdtempSync(join(tmpdir(), 'blocked-lift-')), calls = join(folder, 'calls'), commit = 'd'.repeat(40)
  /** The step by hand, with a GitHub that answers with this list, and clusters that write down what they are asked to change. */
  const lift = (list: string | undefined, letters = A, own = '') => {
    const play = (tool: string, says: string) => writeFileSync(join(folder, tool), `#!/bin/sh\n${says}\n`, { mode: 0o755 })
    rmSync(calls, { force: true })
    play('git', list === undefined ? 'exit 128' : `echo "${commit}\trefs/heads/main"`)
    writeFileSync(join(folder, 'list'), list ?? ''); play('curl', list === undefined ? 'exit 22' : `case "$*" in *${commit}/blocked.yaml) cat "${folder}/list" ;; *) exit 22 ;; esac`)
    play('kubectl', `case "$*" in *imagevalidatingpolicies*) echo '{"items": [{"spec": {"validationActions": ["Deny"], "validations": [{"expression": "[\\"sha256:${own}\\"]"}]}}]}' ;; *" get "*) echo '{"data": {"${A}": "R-1093"}}' ;; *" patch "*) echo "$*" >> "${calls}" ;; esac`)
    const { status, stdout } = spawnSync('bash', [root + 'blocked/lift', `sha256:${letters}`], { encoding: 'utf8', env: { ...process.env, PATH: `${folder}:${process.env.PATH}` } })
    return { status, said: stdout, changed: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [] }
  }
  const long = Array.from({ length: 3000 }, (_, n) => `- sha256:${n.toString(16).padStart(64, '0')} # R-${n}`).join('\n')
  for (const list of [`${HEAD}- sha256:${A} # R-1093\n`, `${HEAD}- sha256:${A} # R-1093\n${long}\n`]) {
    const { status, said, changed } = lift(list)
    assert.equal(status, 1); assert.match(said, /still stands on main/); assert.deepEqual(changed, [])
  }
  const silent = lift(undefined)
  assert.equal(silent.status, 1); assert.match(silent.said, /GitHub does not say.*Nothing was changed/); assert.deepEqual(silent.changed, [])
  const gone = lift(`${HEAD}# - sha256:${A} # R-1093\n`)
  assert.equal(gone.status, 0, gone.said)
  assert.deepEqual(gone.changed.map(call => call.match(/--context k3d-(\w+)/)![1]), ['platform', 'nonprod', 'production'])
  for (const call of gone.changed) assert.ok(call.endsWith(JSON.stringify({ metadata: { annotations: { 'pavedroads.dev/lifts': A } }, data: { [A]: null } })), call)
  assert.deepEqual(lift(HEAD, B).changed, [])
  // The last check has a list of its own. Only when this image stands on it too, somebody has to renew it.
  assert.doesNotMatch(gone.said, /rules\/up/)
  assert.match(lift(HEAD, A, A).said, /still refuses this image. Renew it now: rules\/up on platform; rules\/up on nonprod; rules\/up on production;/)
  rmSync(folder, { recursive: true })
})

test('it runs in every cluster, its figures are collected in every one, and each one asks GitHub itself, each minute', () => {
  const file = files.find(file => file.path === 'programs/blocked.yaml')!, source = objects(file).find(one => one.kind === 'GitRepository'), monitor = objects(file).find(one => one.kind === 'PodMonitor')
  assert.equal(monitor.metadata.labels.release, 'observability-metrics-prometheus')
  assert.match(file.text, /^# clusters: platform nonprod production\n/)
  assert.deepEqual([source.spec.url, source.spec.interval, source.spec.ref], ['https://github.com/pavedroads/security-guardrails', '1m', { branch: 'main' }])
})

test('Security hears of a blocked image that still runs, and somebody of a list that does not arrive', { skip }, () => {
  const [tool, sum] = text('stores/images.list').split('\n').find(line => line.startsWith('quay.io/prometheus/prometheus:'))!.split(/\s+/), folder = mkdtempSync(join(tmpdir(), 'blocked-alarms-'))
  const at = (eval_time: string, alarm: string, ...rings: string[]) => ({ eval_time, expr: `count by (alertname, alarm, to, part, cluster, tier) (ALERTS{alertname="${alarm}", alertstate="firing"})`, exp_samples: rings.map(labels => ({ labels: `{alertname="${alarm}", ${labels}}`, value: 1 })) })
  const runs = (cluster: string, namespace: string, pod: string, values: string) => ({ series: `pave_blocked_image_runs{${cluster && `cluster="${cluster}", `}namespace="${namespace}", pod="${pod}", image="sha256:${A}", record="R-1093"}`, values })
  writeFileSync(join(folder, 'rules.yaml'), stringify(objects(files.find(file => file.path === 'alarms/blocked.yaml')!)[0]!.spec))
  writeFileSync(join(folder, 'play.yaml'), stringify({ rule_files: ['/alarms/rules.yaml'], evaluation_interval: '30s', tests: [{ interval: '30s', input_series: [
    runs('production', 'dp-pavedroads-payouts-production-0a1b2c3d', 'payouts-api-6b9f7c5d8-abcde', '_x10 1x30 stale _x200'), runs('production', 'dp-pavedroads-payouts-production-0a1b2c3d', 'payouts-api-6b9f7c5d8-fghij', '_x10 1x30 stale _x200'), runs('', 'data', 'nats-0', '_x10 1x200'),
    { series: 'pave_blocked_trouble{cluster="production", trouble="not-readable"}', values: '1x200' }, { series: 'pave_blocked_trouble{cluster="nonprod", trouble="not-fetched"}', values: '1x5 stale _x5 1x200' }, { series: 'pave_blocked_trouble{trouble="only-here"}', values: '1x200' },
  ], promql_expr_test: [
    at('4m', 'BlockedImageRuns'), at('6m', 'BlockedImageRuns', 'alarm="blocked-image-runs", to="security", part="dp-pavedroads-payouts-production-0a1b2c3d/payouts-api", cluster="production", tier="critical"', 'alarm="blocked-image-runs", to="security", part="data/nats-0", cluster="platform", tier="standard"'),
    at('30m', 'BlockedImageRuns', 'alarm="blocked-image-runs", to="security", part="data/nats-0", cluster="platform", tier="standard"'),
    at('4m30s', 'BlockedListNotRead'), at('6m', 'BlockedListNotRead', 'alarm="blocked-list-not-read", part="the list of blocked images", cluster="production", tier="critical"'),
    at('16m', 'BlockedListNotRead', 'alarm="blocked-list-not-read", part="the list of blocked images", cluster="production", tier="critical"', 'alarm="blocked-list-not-read", part="the list of blocked images", cluster="nonprod", tier="standard"'),
    at('59m', 'BlockedOnlyHere'), at('61m', 'BlockedOnlyHere', 'alarm="blocked-list-not-read", part="a line that is gone from the list of blocked images", cluster="platform", tier="low"'),
  ] }] }))
  const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '--network', 'none', '--memory', '512m', '--user', `${process.getuid?.()}:${process.getgid?.()}`, '-v', `${folder}:/alarms:ro`, '-w', '/tmp', '--entrypoint', '/bin/promtool', `${tool}@${sum}`, 'test', 'rules', '/alarms/play.yaml'], { encoding: 'utf8' })
  rmSync(folder, { recursive: true })
  assert.equal(status, 0, stdout + stderr)
})
