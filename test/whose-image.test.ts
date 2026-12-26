// Whose image is it, and may it start here? Kyverno's own command answers, in the version of the clusters, with our rule as it stands.
// Two things are played: GitHub as a signer (test/github.ts), and our store, both with nothing but what this computer has.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import * as words from '@pavedroads/specs/words'
import { render, security, type Values } from '../rules/render.ts'
import { type Fake, fakeRegistry } from '../stores/filler/test/fake-registry.ts'
import { text } from './files.ts'
import { attach, github, sharedBuild, type Run, type Said } from './github.ts'
import { NAMES, type Name } from './names.ts'

/** Of the makers of Kyverno, signed by their release of this version. It goes along with the Kyverno in stores/images.list. */
const JUDGE = 'ghcr.io/kyverno/kyverno-cli:v1.20.1-rc.2@sha256:079d8c1588bf05a9e3e39f21534c2d201b2c7ba4126d8041d5e4d2d9e4d2d7b6'
const skip = spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'Docker is not on this computer'

/** The six apps from before, each with its repository. What says one of the two names that it had before (`namesOf`) still starts. */
const six = { payments: 'product-api-payments', refunds: 'product-api-refunds', payouts: 'product-api-payouts', ledger: 'product-api-ledger', 'merchant-app': 'product-web-merchant-app', 'practice-letters': 'product-api-practice-letters' }
/** GitHub's number of their repositories. It stays when the name changes. */
const numbers: Record<string, string> = { payments: '1510925773', refunds: '1510921210', payouts: '1510923236', ledger: '1510913516', 'merchant-app': '1510921023', 'practice-letters': '1510902153' }
const { appOf, appRepository, componentTypes, namesOf } = words
const LONG = 'pre-production-of-us'      // no environment of ours is so long that its name is cut, but the engine would cut it
const places = { nonprod: ['development', 'staging', LONG], production: ['production'] }
/** The place of an app in an environment, the way the engine names it. */
const cell = (app: string, environment: string) => `dp-pavedroads-${app.slice(0, 13)}-${environment.slice(0, 12)}-${createHash('sha256').update(`dp-pavedroads-${app}-${environment}`).digest('hex').slice(0, 8)}`
const preview = (app: string, number: number) => cell(`${app}-pr-${number}`, 'preview')
const from = (repository: string, more: Partial<Run> = {}): Run => {
  const number = numbers[Object.entries(six).find(([, now]) => namesOf(now).includes(repository))?.[0] ?? '']
  return { repository: `pavedroads/${repository}`, ...number ? { number } : {}, ...more }
}
const pull = (number: number): Partial<Run> => ({ ref: `refs/pull/${number}/merge`, trigger: 'pull_request' })

/** The three versions from before the shared build got its name of today, and the first one after it. */
const security_ = { ...security(text('rules/security/build-versions.yaml'), text('rules/security/blocked.yaml')), appVersions: ['v1.0.0', 'v1.0.1', 'v1.1.0', 'v1.3.0'] }, version = security_.appVersions.at(-1)!
const ANOTHER = /belongs to another app, another branch or another pull request/, NO_RECORD = /no build record of ours/

describe('whose image is it', { skip }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'whose-image-')), signer = github(version)
  let store: Fake, number = 0
  /** Go's registry client asks first whether anybody is there. The played store has no answer to that. */
  const door = createServer((ask, answer) => {
    if (ask.url === '/v2/') return void answer.end('{}')
    request(store.url + ask.url, { method: ask.method!, headers: ask.headers }, from => { answer.writeHead(from.statusCode!, from.headers); from.pipe(answer) }).end()
  })
  before(async () => { store = await fakeRegistry(true); await new Promise<void>(done => door.listen(0, '127.0.0.1', done)) })
  after(async () => { door.closeAllConnections(); door.close(); await store.close(); rmSync(folder, { recursive: true }) })

  /** Would these start? One answer for each: nothing when it starts, or why it does not. */
  const judge = async (cluster: 'nonprod' | 'production', cases: [Run | undefined, string][], { rule = 'sec-01-apps', repo = 'pavedroads/any', said: other }: { rule?: string, repo?: string, said?: Said } = {}): Promise<string[]> => {
    const at = `127.0.0.1:${(door.address() as AddressInfo).port}`, here = join(folder, String(number++)), own = JSON.parse(text(`rules/${cluster}.json`)) as Values
    mkdirSync(join(here, 'rules'), { recursive: true })
    // The rule word for word. Only whom it trusts and where our store stands are exchanged, and one long environment is added.
    writeFileSync(join(here, 'rules/rule.yaml'), render(text(`rules/templates/${rule}.yaml`), { ...own, ...security_, environments: places[cluster], startImages: [], named: [] }, signer.root, text('rules/trust/permit.pub')).replaceAll(own.store, at))
    const pods = await Promise.all(cases.map(async ([run, namespace], n) => {
      const digest = store.image(repo, { layers: [`${number} ${n}`] }), { bytes } = await store.registry.document(repo, digest)
      if (run) await attach(store.registry, repo, { digest, size: bytes.length }, signer.record(digest, run, other), other?.type)
      return { apiVersion: 'v1', kind: 'Pod', metadata: { name: `case-${n}`, namespace }, spec: { containers: [{ name: 'main', image: `${at}/${repo}@${digest}` }] } }
    }))
    writeFileSync(join(here, 'pods.yaml'), pods.map(pod => JSON.stringify(pod)).join('\n---\n'))
    const spaces = [...new Set(cases.map(([, namespace]) => namespace))].map(name => ({ name, labels: { 'kubernetes.io/metadata.name': name } }))
    writeFileSync(join(here, 'values.yaml'), JSON.stringify({ apiVersion: 'cli.kyverno.io/v1alpha1', kind: 'Value', metadata: { name: 'values' }, globalValues: { 'request.operation': 'CREATE' }, namespaceSelector: spaces }))
    const child = spawn('docker', ['run', '--rm', '--network', 'host', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '1g', '--user', `${process.getuid?.()}:${process.getgid?.()}`, '-e', 'HOME=/tmp', '-v', `${here}:/here:ro`, JUDGE,
      'apply', '/here/rules', '--resource', '/here/pods.yaml', '--registry', '--values-file', '/here/values.yaml', '--policy-report', '--output-format', 'json'])
    let said = '', wrong = ''; child.stdout.on('data', data => { said += data }); child.stderr.on('data', data => { wrong += data })
    await new Promise(done => child.on('close', done))
    assert.ok(said.includes('{'), `the judge gave no report: ${said}${wrong}`)
    const results = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)).results as { result: string, message: string, resources: { name: string }[] }[]
    return cases.map((_, n) => {
      const mine = results.filter(one => one.resources[0]!.name === `case-${n}`)
      assert.equal(mine.length, 1, `case ${n} was judged ${mine.length} times`)
      return mine[0]!.result === 'pass' ? '' : mine[0]!.message
    })
  }
  const allStart = async (cluster: 'nonprod' | 'production', cases: [Run, string][]) => assert.deepEqual((await judge(cluster, cases)).map((why, n) => why && `${cases[n]![0].repository} in ${cases[n]![1]}: ${why}`).filter(Boolean), [])
  const noneStarts = async (cluster: 'nonprod' | 'production', why: RegExp, cases: [Run | undefined, string][]) => (await judge(cluster, cases)).forEach((said, n) => assert.match(said, why, `${JSON.stringify(cases[n]![0])} in ${cases[n]![1]}`))

  test('the judge has the version of the clusters', () => assert.equal(/:(v[^@]+)@/.exec(JUDGE)![1], /\/kyverno\/kyverno:(\S+)/.exec(text('stores/images.list'))![1]))

  test('The repository has the longer name', async () => {
    for (const cluster of ['nonprod', 'production'] as const) await allStart(cluster, Object.entries(six).flatMap(([app, repository]) => places[cluster].map(environment => [from(repository), cell(app, environment)] as [Run, string])))
    // Whatever the type, and also when a name is as long as it may be, or is cut in the name of its place.
    const names = ['loyalty', 'practice-lettuce', 'api-payments', 'x'.repeat(words.longestName), 'a'.repeat(13), 'a'.repeat(14)]
    await allStart('nonprod', names.flatMap(app => componentTypes.map(type => [from(appRepository(type, app)), cell(app, type === 'web' ? LONG : 'staging')] as [Run, string])))
  })

  test('An image from before', async () => {
    for (const cluster of ['nonprod', 'production'] as const) await allStart(cluster, Object.entries(six).flatMap(([app, now]) => namesOf(now).slice(1).flatMap(name => places[cluster].map(environment => [from(name), cell(app, environment)] as [Run, string]))))
    // Only these six. An app that comes later has no image from before.
    await noneStarts('nonprod', ANOTHER, ['loyalty', 'practice-owen', 'practice-app', 'pave', 'clusters'].flatMap(app => [app, `app-api-${app}`].map(name => [from(name), cell(app, 'staging')] as [Run, string])))
  })

  test('Somebody takes the old name', async () => {
    const strangers = ['1700000001', '', numbers.refunds!]      // a new repository gets a new number. The last one is right for refunds only
    for (const cluster of ['nonprod', 'production'] as const) {
      // Under each name that it ever had, and under one with another type: these six are known by their number, whatever the name says.
      const cases = Object.entries(six).flatMap(([app, repository]) => [...namesOf(repository), ...componentTypes.flatMap(type => [appRepository(type, app), `app-${type}-${app}`])].flatMap(name => strangers.filter(number => number !== numbers[app]).map(number => [from(name, { number }), cell(app, places[cluster][0]!)] as [Run, string])))
      await noneStarts(cluster, ANOTHER, cases)
    }
    // And whoever has the right number, but no name from before, is nobody.
    await noneStarts('nonprod', ANOTHER, ['loyalty', 'practice-owen'].flatMap(app => [app, `app-api-${app}`].flatMap(name => [numbers.payments!, ''].map(number => [from(name, { number }), cell(app, 'staging')] as [Run, string]))))
  })

  test('Pushed by hand, or a neighbour\'s', async () => {
    const refunds = cell('refunds', 'staging')
    await noneStarts('nonprod', NO_RECORD, [[undefined, refunds]])
    await noneStarts('nonprod', ANOTHER, [...componentTypes.map(type => appRepository(type, 'practice-owen')), ...Object.values(six).flatMap(namesOf).filter(name => !name.endsWith('refunds'))].map(repository => [from(repository), refunds]))
    await noneStarts('production', ANOTHER, [...componentTypes.map(type => appRepository(type, 'practice-owen')), ...namesOf(six.payments)].map(repository => [from(repository), cell('refunds', 'production')]))
    // The same first 13 letters, so only the end of the place's name tells the two apart.
    await noneStarts('nonprod', ANOTHER, [[from('product-api-practice-lettuce'), cell('practice-letters', 'staging')], [from('product-api-practice-letters'), cell('practice-lettuce', 'staging')]])
  })

  test('A name that only looks like one', async () => {
    const strange = [...NAMES.flatMap(([name, app]) => app ? [] : [name]), ...[...words.tools, ...words.plain, ...words.ourThings, ...words.programs, ...words.takenWords].flatMap(ours => [appRepository('api', ours), `app-api-${ours}`])]
    // Each one in the place of payments, in the one that its whole name would have, and in the one of whatever follows the second hyphen. Also with the number of payments, so nothing but the name stops it.
    const cases = strange.flatMap(name => ['payments', name, name.split('-').slice(2).join('-')].filter(app => /^[\w.-]+$/.test(app)).flatMap(app => [{}, { number: numbers.payments! }].map(more => [from(name, more), cell(app, 'staging')] as [Run, string])))
    await noneStarts('nonprod', ANOTHER, cases)
  })

  test('One list of names, and three answers: the shared words and this rule say of each one what a person wrote down', async () => {
    assert.deepEqual(NAMES.map(([name]) => [name, appOf(name)]), NAMES.map(([name, app]) => [name, app]))
    const apps = NAMES.filter((one): one is [string, string, Name[2]] => one[1] !== undefined)
    await allStart('nonprod', apps.filter(([, , form]) => form !== 'bare').map(([name, app]) => [from(name), cell(app, 'staging')]))
    await noneStarts('nonprod', ANOTHER, apps.filter(([, , form]) => form === 'bare').map(([name, app]) => [from(name), cell(app, 'staging')]))
    // The number of payments does not make an app out of another one.
    await noneStarts('nonprod', ANOTHER, apps.filter(([, app]) => app !== 'payments').map(([name]) => [from(name, { number: numbers.payments! }), cell('payments', 'staging')]))
  })

  test('the rule and the shared words name the same app', async () => {
    const parts = ['payments', 'merchant-app', 'app', 'apps', 'api', 'web-shop', 'k3s', 'k3s-1', 'team', 'teams', 'team-x', 'company-x', 'platform-x', 'security-x', 'companies', 'door', 'doors', 'a', 'a-1', '1-a', 'a--b', 'pave', 'paved', 'x'.repeat(20), 'x'.repeat(21), `${'x'.repeat(18)}-y`, `${'x'.repeat(19)}-y`]
    const names = ['product', 'team', 'api', 'app', 'product-api', 'product-web', 'product-worker', 'product-job', 'product-custom', 'product-service', 'product-product', 'product-app', 'app-api', 'app-web', 'app-product'].flatMap(front => parts.map(part => `${front}-${part}`))
    const answers = await judge('nonprod', names.map(name => { const app = name.replace(/^(product|app)-[a-z]+-/, ''), number = numbers[app]; return [from(name, number ? { number } : {}), cell(app, 'staging')] }))
    assert.deepEqual(names.filter((_, n) => answers[n] === ''), names.filter(name => { const app = appOf(name); return app && (name.startsWith('product-') || Object.hasOwn(six, app)) }))
  })

  test('A preview has its own place', async () => {
    const both = (cases: (repository: string) => [Run, string][]) => namesOf(six.refunds).flatMap(cases)
    // Also for an app whose name is long. And an app that is called like a preview is an app like any other.
    await allStart('nonprod', [...both(repository => [[from(repository, pull(41)), preview('refunds', 41)]]), [from('product-api-practice-letters', pull(7)), preview('practice-letters', 7)], [from('product-api-refunds-pr-41'), cell('refunds-pr-41', 'staging')]])
    await noneStarts('nonprod', ANOTHER, both(repository => [[from(repository, pull(41)), preview('refunds', 42)], [from(repository, pull(41)), preview('payouts', 41)], [from(repository, pull(41)), preview(`${repository}x`, 41)]]))
    await noneStarts('nonprod', NO_RECORD, [...both(repository => [[from(repository, pull(41)), cell('refunds', 'staging')], [from(repository, pull(41)), cell('refunds', 'development')], [from(repository), preview('refunds', 41)]]), [from('product-api-refunds-pr-41'), preview('refunds', 41)]])
    await noneStarts('production', NO_RECORD, both(repository => [[from(repository, pull(41)), cell('refunds', 'production')], [from(repository, pull(41)), preview('refunds', 41)]]))
  })

  test('Each version of the shared build signs with the name that it had then', async () => {
    const by = (version: string, home: string): [Run, string] => [from('product-api-payments', { signer: sharedBuild(version, home) }), cell('payments', 'staging')]
    await allStart('nonprod', [by('v1.0.0', 'workflows'), by('v1.0.1', 'workflows'), by('v1.1.0', 'workflows'), by('v1.3.0', 'platform-workflows')])
    await noneStarts('nonprod', NO_RECORD, [by('v1.1.0', 'platform-workflows'), by('v1.3.0', 'workflows'), by('v1.2.0', 'platform-workflows'), by('v1.3.0', 'platform-images')])
  })

  test('Our copy of what somebody else built', async () => {
    const copy = { rule: 'sec-01-copies', repo: 'pavedroads/images/nats', said: { type: 'https://pavedroads.dev/evidence/copy/v1', predicate: { name: 'nats', use: 'as-is' } } }
    const by = (home: string, ref = 'refs/heads/main', file = 'copy'): [Run, string] => [from(home, { ref, signer: `https://github.com/pavedroads/${home}/.github/workflows/${file}.yml@${ref}` }), cell('payments', 'staging')]
    assert.deepEqual(await judge('nonprod', [by('platform-images')], copy), [''])
    for (const why of await judge('nonprod', [by('images'), by('platform-images', 'refs/heads/other'), by('platform-images', undefined, 'ci'), by('platform-clusters')], copy)) assert.match(why, /this is not our copy/)
    for (const why of await judge('nonprod', [by('platform-images')], { ...copy, said: { ...copy.said, predicate: { name: 'nats', use: 'base' } } })) assert.match(why, /does not run by itself/)
  })

  test('Another branch, another owner, another build', async () => {
    const here = cell('payments', 'staging'), mine = 'product-api-payments'
    await noneStarts('nonprod', NO_RECORD, [
      [from(mine, { ref: 'refs/heads/other' }), here], [from(mine, { ref: 'refs/tags/v1.0.0' }), here], [from(mine, { trigger: 'workflow_dispatch' }), here], [from(mine, { runner: 'self-hosted' }), here],
      [from(mine, { owner: '68448710' }), here], [{ repository: 'pavedroadz/product-api-payments', owner: '68448710' }, here],
      [from(mine, { signer: `https://github.com/pavedroads/${mine}/.github/workflows/app.yml@refs/tags/${version}` }), here], [from(mine, { signer: sharedBuild('v0.0.1') }), here], [from(mine, { signer: sharedBuild('main').replace('/tags/', '/heads/') }), here],
      [from(mine, { signer: sharedBuild(version, undefined, 'tool.yml') }), here]])
    // The certificate is right, and the text of the record says something else. The other owner's name is as long as ours.
    await noneStarts('nonprod', ANOTHER, [[from(mine, { says: { ref: 'refs/heads/other' } }), here], [from(mine, { says: { repository: 'pavedroads/product-api-refunds' } }), here], [from(mine, { says: { repository: 'pavedroadz/product-api-payments' } }), here]])
  })
})
