// No shell in a running program, and yet the copies of the databases are made. A real Kubernetes of our version answers here: its API alone, in a container without any right, for half a minute.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { after, before, describe, test } from 'node:test'
import { render, security } from '../rules/render.ts'
import { text } from './files.ts'

const [name, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('docker.io/rancher/k3s:'))!.split(/\s+/)
const skip = spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'Docker is not on this computer', box = `clusters-shell-${process.pid}`
const OPERATOR = 'system:serviceaccount:cnpg-system:cnpg-cloudnative-pg', WHOLE_COPY = ['/controller/manager', 'backup', 'refunds-db-20261225054508']

const kubectl = (args: string[], input?: string) => {
  const { status, stdout, stderr } = spawnSync('docker', ['exec', '-i', box, 'kubectl', '--kubeconfig', '/tmp/kubeconfig', ...args], { encoding: 'utf8', input: input ?? '' })
  return { ok: status === 0, said: stdout + stderr }
}
const must = (args: string[], input?: string): string => { const { ok, said } = kubectl(args, input); assert.ok(ok, said); return said }
const until = async (what: string, is: () => boolean, seconds: number) => { for (const end = Date.now() + seconds * 1000; !is(); await new Promise(done => setTimeout(done, 200))) assert.ok(Date.now() < end, `not after ${seconds} seconds: ${what}`) }

/** Asks for a command in the running database, with every right that Kubernetes gives. What answers is the rule, or the place that would start it. */
const ask = (command: string[], { who = OPERATOR, container = 'postgres', how = 'exec', more = '' } = {}): string => {
  const words = new URLSearchParams([['container', container], ['stdout', 'true'], ['stderr', 'true'], ...(how === 'exec' ? command.map(word => ['command', word]) : [])])
  return kubectl(['create', '--raw', `/api/v1/namespaces/refunds/pods/refunds-db-1/${how}?${words}${more}`, '-f', '-', `--as=${who}`, '--as-group=system:masters']).said
}
const NO = /SEC-01: no shell in a running program/

describe('no shell in a running program', { skip }, () => {
  before(async () => {
    execFileSync('docker', ['run', '-d', '--rm', '--name', box, '--memory', '1g', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--tmpfs', '/run', '--tmpfs', '/tmp', '--tmpfs', '/var/lib/rancher:exec', `${name}@${digest}`,
      'server', '--disable-agent', '--disable-scheduler', '--disable-cloud-controller', '--disable-kube-proxy', '--disable-network-policy', '--disable-helm-controller', '--disable=coredns,servicelb,traefik,local-storage,metrics-server', '--flannel-backend=none', '--egress-selector-mode=disabled', '--write-kubeconfig=/tmp/kubeconfig'], { stdio: ['ignore', 'ignore', 'inherit'] })
    await until('Kubernetes answers', () => kubectl(['get', '--raw', '/readyz']).ok, 60)
    must(['create', 'namespace', 'refunds']); await until('the namespace is ready', () => kubectl(['-n', 'refunds', 'get', 'serviceaccount', 'default']).ok, 15)
    must(['create', '-f', '-'], JSON.stringify({ apiVersion: 'v1', kind: 'Pod', metadata: { name: 'refunds-db-1', namespace: 'refunds' }, spec: { containers: ['postgres', 'plugin-barman-cloud'].map(name => ({ name, image: 'any' })) } }))
    const values = { ...JSON.parse(text('rules/production.json')), ...security(text('rules/security/build-versions.yaml'), text('rules/security/blocked.yaml')), startImages: [], named: [] }
    must(['create', '-f', '-'], render(text('rules/templates/vap-shell.yaml'), values, text('rules/trust/trusted_root.json'), text('rules/trust/permit.pub')))
    await until('the rule holds', () => NO.test(ask(['sh'])), 15)
  })
  after(() => { spawnSync('docker', ['rm', '-f', '-v', box]) })

  test('the operator of the databases makes a whole copy', () => assert.match(ask(WHOLE_COPY), /does not have a host assigned/, 'the rule lets it in, and only then Kubernetes looks where the database runs'))

  test('and can do nothing else in there', () => {
    for (const [what, said] of Object.entries({
      'a shell': ask(['sh']), 'a fourth word': ask([...WHOLE_COPY, '--log-level=debug']), 'another word': ask(['/controller/manager', 'instance', 'run']), 'no name': ask(WHOLE_COPY.slice(0, 2)), 'nothing at all': ask([]),
      'another container': ask(WHOLE_COPY, { container: 'plugin-barman-cloud' }), 'no container named': ask(WHOLE_COPY, { container: '' }), 'with a way in': ask(WHOLE_COPY, { more: '&stdin=true' }), 'with a terminal': ask(WHOLE_COPY, { more: '&tty=true' }), 'hanging on to it': ask([], { how: 'attach' })
    })) assert.match(said, NO, what)
  })

  test('and nobody else can say the same words', () => {
    for (const who of ['leila-haddad', 'system:admin', 'system:serviceaccount:refunds:cnpg-cloudnative-pg', 'system:serviceaccount:cnpg-system:default']) assert.match(ask(WHOLE_COPY, { who }), NO, who)
  })

  test('the tool for a look can still be hung on to, and the program beside it cannot', () => {
    assert.doesNotMatch(ask([], { who: 'look-door', how: 'attach', container: 'look-1798170000' }), NO)
    assert.match(ask([], { who: 'look-door', how: 'attach' }), NO)
    assert.match(ask(['sh'], { who: 'look-door', container: 'look-1798170000' }), NO)
  })
})
