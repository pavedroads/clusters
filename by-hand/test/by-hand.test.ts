import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { Touches, type Touch } from '../touch.ts'

/** A folder of its own. It is gone when the tests end. */
const made: string[] = [], fresh = (name: string) => { made.push(mkdtempSync(join(tmpdir(), name))); return made.at(-1)! }
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

const ORIGIN = 'http://by-hand.production.pavedroads.localhost:7080', HOST = 'by-hand.production.pavedroads.localhost'
const folder = fresh('by-hand-'), sha = (data: string | Buffer) => createHash('sha256').update(data).digest()

/** A key made of code. `more` bends one thing. */
class Key {
  readonly pair = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  readonly id = sha(this.pair.publicKey.export({ type: 'spki', format: 'der' })).toString('base64url')
  readonly line = { id: this.id, key: this.pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }
  touch(challenge: string, more: { origin?: string, host?: string, flags?: number, type?: string, crossOrigin?: boolean } = {}): Touch {
    const client = Buffer.from(JSON.stringify({ type: more.type ?? 'webauthn.get', challenge, origin: more.origin ?? ORIGIN, crossOrigin: more.crossOrigin ?? false }))
    const data = Buffer.concat([sha(more.host ?? HOST), Buffer.from([more.flags ?? 5, 0, 0, 0, 1])])
    return { id: this.id, clientDataJSON: client.toString('base64url'), authenticatorData: data.toString('base64url'), signature: sign('sha256', Buffer.concat([data, sha(client)]), this.pair.privateKey).toString('base64url') }
  }
}
const chloe = new Key(), stranger = new Key()

// A pretend Kubernetes: things by their address, and patches that merge as Kubernetes merges them.
const CELL = 'dp-pavedroads-refunds-production-1a2b', things = new Map<string, any>()
let asked = new Set<string>(), starts = true
const merge = (old: any, patch: any): any => patch === null || typeof patch !== 'object' || Array.isArray(patch) ? patch : Object.fromEntries(Object.entries({ ...old, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, merge(old?.[k], v)])) }).filter(([, v]) => v !== null))
const kubernetes = createServer(async (q, a) => {
  const url = new URL(q.url!, 'http://x'), path = url.pathname, end = (code: number, said: object) => a.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(said))
  let body = ''; for await (const part of q) body += part
  const [, group, resource] = /^\/apis?\/(?:([a-z0-9.]+)\/)?v\d\/(?:namespaces\/[^/]+\/)?(namespaces|[a-z]+)/.exec(path)!
  asked.add(`${q.method === 'PATCH' ? 'patch' : 'get'} ${group ?? 'core'} ${resource}${path.endsWith('/scale') ? '/scale' : ''}`)
  if (q.headers.authorization !== 'Bearer the pod pass') return end(401, {})
  if (q.method === 'PATCH') {
    assert.equal(q.headers['content-type'], 'application/merge-patch+json')
    const at = path.replace(/\/scale$/, ''), old = things.get(at)
    if (!old) return end(404, { message: 'not there' })
    things.set(at, merge(old, JSON.parse(body)))
    if (path.endsWith('/scale') && (starts || !things.get(at).spec.replicas)) things.get(at).status = { readyReplicas: things.get(at).spec.replicas }
    return end(200, things.get(at))
  }
  if (things.has(path)) return end(200, things.get(path))
  const wanted = (url.searchParams.get('labelSelector') ?? '').split(',').filter(Boolean).map(w => w.split('='))
  end(200, { items: [...things].filter(([at]) => at.startsWith(`${path}/`) && !at.slice(path.length + 1).includes('/')).map(([, one]) => one).filter(one => wanted.every(([k, v]) => v ? one.metadata.labels[k] === v : k in one.metadata.labels)) })
})
const put = (path: string, spec: object, status = {}) => things.set(path, { metadata: { name: path.split('/').at(-1), labels: {}, annotations: {} }, spec, status })
const IMAGE = { old: `sha256:${'a'.repeat(64)}`, bad: `sha256:${'b'.repeat(64)}` }
const deployment = (name: string, replicas: number, image: string) => put(`/apis/apps/v1/namespaces/${CELL}/deployments/${name}`, { replicas, template: { spec: { containers: [{ image: `store.pavedroads.internal/pavedroads/refunds@${image}` }] } } }, { readyReplicas: replicas })
let inGit = '', git = 200
const github = createServer((q, a) => a.writeHead(q.url === '/apps/refunds/production.yaml' ? git : 404).end(inGit))
const copies = () => Object.fromEntries([...things].filter(([at]) => at.includes('/deployments/')).map(([, d]) => [d.metadata.name, d.spec.replicas]))
const cluster = (service: string, weight: number) => ({ name: `${CELL}/${service}:8080`, weight })
beforeEach(() => {
  things.clear(); asked = new Set(); starts = true; git = 200; inGit = `version: v1.2.0\nimage: ${IMAGE.bad}\n`
  const space = (name: string, labels: object, annotations = {}) => things.set(`/api/v1/namespaces/${name}`, { metadata: { name, labels, annotations } })
  space(CELL, { 'pavedroads.dev/app': 'refunds', 'openriti.dev/environment': 'production' }, { 'pavedroads.dev/back': '{"api":"main","sender":"next"}' })
  space('dp-ledger', { 'pavedroads.dev/app': 'ledger', 'openriti.dev/environment': 'production' }, { 'pavedroads.dev/back': '{}' })
  space('outward', {})
  deployment('refunds-api', 0, IMAGE.old); deployment('refunds-api-next', 3, IMAGE.bad); deployment('refunds-sender', 1, IMAGE.bad); deployment('refunds-sender-next', 0, IMAGE.old)
  put(`/apis/batch/v1/namespaces/${CELL}/cronjobs/refunds-nightly`, { suspend: false })
  put(`/apis/batch/v1/namespaces/${CELL}/jobs/refunds-nightly-1`, {}, { active: 1 }); put(`/apis/batch/v1/namespaces/${CELL}/jobs/refunds-nightly-0`, {}, {})
  put(`/apis/gateway.networking.k8s.io/v1/namespaces/${CELL}/httproutes/refunds-api-public`, { rules: [{ matches: [{ path: { value: '/' } }], backendRefs: [{ name: 'refunds-api-next', port: 8080, weight: 100 }, { name: 'refunds-api', port: 8080, weight: 0 }] }] })
  put(`/apis/cilium.io/v2/namespaces/${CELL}/ciliumenvoyconfigs/refunds-api`, { resources: [{ name: 'listener' }, { name: 'refunds-api', virtual_hosts: [{ routes: [{ route: { timeout: '15s', weighted_clusters: { clusters: [cluster('refunds-api', 50), cluster('refunds-api-next', 50)] } } }] }] }] })
})

let child: ChildProcess, lines = '', base = '', environment: Record<string, string>
async function until(good: () => unknown) { for (let i = 0; i < 200 && !await good(); i++) await new Promise(done => setTimeout(done, 25)); assert.ok(await good(), `${good}\n${lines}`) }
async function start() { child = spawn(process.execPath, ['main.ts'], { cwd: join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'inherit'], env: environment }); child.stdout!.on('data', d => { lines += d }); await until(() => fetch(`${base}/health`).then(a => a.ok, () => false)) }
async function stop() { child.kill('SIGKILL'); await new Promise(done => child.once('exit', done)) }
before(async () => {
  await new Promise(done => kubernetes.listen(0, '127.0.0.1', () => done(undefined)))
  await new Promise(done => github.listen(0, '127.0.0.1', () => done(undefined)))
  const free = createServer().listen(0, '127.0.0.1'); await new Promise(done => free.once('listening', done)); const { port } = free.address() as any; free.close()
  writeFileSync(join(folder, 'pass'), 'the pod pass\n'); writeFileSync(join(folder, 'keys.json'), JSON.stringify({ 'chloe-dubois': [chloe.line] }))
  base = `http://127.0.0.1:${port}`
  environment = { PORT: String(port), ADDRESS: ORIGIN, KEYS_FILE: join(folder, 'keys.json'), PASS_FILE: join(folder, 'pass'), KUBERNETES: `http://127.0.0.1:${(kubernetes.address() as any).port}`, LOOK_EVERY_MS: '100', ASK_GIT_EVERY_MS: '100', GIT: `http://127.0.0.1:${(github.address() as any).port}` }
  await start()
})
after(() => { child.kill('SIGKILL'); setTimeout(() => process.exit(), 100) })
const call = async (path: string, body?: object) => { const a = await fetch(base + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}); return { status: a.status, body: await a.json() as any } }
const press = async (act: string, app = 'refunds') => (await call('/v1/ask', { do: act, app })).body.challenge
const use = async () => (await call('/v1/uses')).body.uses.at(-1)      // the newest one stands at the end

test('Chloe at night: refunds goes back with the emergency key, and Security learns who did it', async () => {
  assert.deepEqual((await call('/v1/apps')).body, { apps: [{ app: 'ledger', canGoBack: false }, { app: 'refunds', canGoBack: true }], keys: [chloe.id] })
  assert.deepEqual(await call('/v1/do', chloe.touch(await press('back'))), { status: 200, body: { says: 'refunds goes back. That takes about a minute.' } })
  await until(async () => (await use())?.state === 'back at the version before')
  assert.deepEqual(copies(), { 'refunds-api': 3, 'refunds-api-next': 0, 'refunds-sender': 0, 'refunds-sender-next': 1 }, 'as many copies as before, and the bad version is gone')
  assert.deepEqual(things.get(`/apis/gateway.networking.k8s.io/v1/namespaces/${CELL}/httproutes/refunds-api-public`).spec.rules, [{ matches: [{ path: { value: '/' } }], backendRefs: [{ name: 'refunds-api', port: 8080, weight: 100 }] }])
  assert.deepEqual(things.get(`/apis/cilium.io/v2/namespaces/${CELL}/ciliumenvoyconfigs/refunds-api`).spec.resources[1].virtual_hosts[0].routes[0].route, { timeout: '15s', weighted_clusters: { clusters: [cluster('refunds-api', 100)] } })
  assert.equal(things.get(`/apis/batch/v1/namespaces/${CELL}/cronjobs/refunds-nightly`).spec.suspend, true)
  assert.equal(things.get(`/api/v1/namespaces/${CELL}`).metadata.labels['pavedroads.dev/by-hand'], 'chloe-dubois', 'the delivery leaves this app alone')
  const { app, do: act, who } = await use()
  assert.deepEqual([app, act, who], ['refunds', 'back', 'chloe-dubois'])
  assert.match(lines, /EMERGENCY KEY: chloe-dubois goes back with refunds/)
})

test('stop: nothing of the app runs, and going back later brings the copies again', async () => {
  await call('/v1/do', chloe.touch(await press('stop')))
  await until(async () => (await use())?.state === 'stopped. Its data stays')
  assert.deepEqual(Object.values(copies()), [0, 0, 0, 0])
  assert.deepEqual(['nightly-1', 'nightly-0'].map(j => things.get(`/apis/batch/v1/namespaces/${CELL}/jobs/refunds-${j}`).spec.suspend), [true, undefined])
  await call('/v1/do', chloe.touch(await press('back')))
  await until(async () => (await use())?.state === 'back at the version before')
  assert.deepEqual(copies(), { 'refunds-api': 3, 'refunds-api-next': 0, 'refunds-sender': 0, 'refunds-sender-next': 1 })
})

test('Stop counts also while the app is still going back, and Security sees both', async () => {
  starts = false      // the version before does not start, so going back waits up to three minutes
  await call('/v1/do', chloe.touch(await press('back'))); await until(() => copies()['refunds-api'] === 3)
  assert.equal((await call('/v1/do', chloe.touch(await press('stop')))).body.says, 'refunds stops. Its data stays.')
  await until(async () => (await use())?.state === 'stopped. Its data stays')
  assert.deepEqual(Object.values(copies()), [0, 0, 0, 0])
  assert.match(lines, /EMERGENCY KEY: refunds is stopped\. Its data stays/)
  assert.deepEqual((await call('/v1/uses')).body.uses.map((u: any) => [u.do, u.state]), [['back', 'left to a newer touch'], ['stop', 'stopped. Its data stays']])
  starts = true
  for (let i = 0; i < 6; i++) for (const act of ['back', 'stop']) { await call('/v1/do', chloe.touch(await press(act))); await until(async () => (await use())?.state.startsWith(act === 'back' ? 'back at' : 'stopped')) }
  assert.equal((await call('/v1/uses')).body.uses.length, 10, 'the last ten stay on the cell')
})

test('what only the bad version has stops too, and the page names it', async () => {
  deployment('refunds-mailer', 1, IMAGE.bad); deployment('refunds-same', 2, IMAGE.old)
  await call('/v1/do', chloe.touch(await press('back')))
  await until(async () => (await use())?.state === 'back at the version before. It has no mailer, so that stopped')
  assert.deepEqual([copies()['refunds-mailer'], copies()['refunds-same']], [0, 2])
  inGit = `version: v1.1.0\nimage: ${IMAGE.old}\n`
  await until(() => things.get(`/api/v1/namespaces/${CELL}`).metadata.labels['pavedroads.dev/by-hand'] === undefined)
})

test('the delivery leaves the app alone until Git says the same', async () => {
  const mark = () => things.get(`/api/v1/namespaces/${CELL}`).metadata.labels['pavedroads.dev/by-hand'], wait = () => new Promise(done => setTimeout(done, 350))
  await call('/v1/do', chloe.touch(await press('back'))); await until(async () => (await use())?.state === 'back at the version before')
  await wait(); assert.equal(mark(), 'chloe-dubois', 'Git still names v1.2.0')
  git = 503; inGit = `version: v1.1.0\nimage: ${IMAGE.old}\n`
  await wait(); assert.equal(mark(), 'chloe-dubois', 'GitHub is down')
  git = 200
  await until(() => mark() === undefined)
  assert.match((await use()).over, /^20/, 'Security can still see it')
  assert.deepEqual((await call('/v1/apps')).body.apps[1], { app: 'refunds', canGoBack: true })
  await call('/v1/do', chloe.touch(await press('stop'))); await until(async () => (await use())?.state.startsWith('stopped'))
  await wait(); assert.equal(mark(), 'chloe-dubois', 'Git does not say that the app is stopped')
  inGit += 'paused: R-1101\n'
  await until(() => mark() === undefined)
})

test('a broken list of keys is named, and ours is whole', async () => {
  const file = join(folder, 'keys.json'), good = readFileSync(file, 'utf8')
  writeFileSync(file, '')
  const { status, body } = await call('/v1/apps')
  writeFileSync(file, good)
  assert.equal(status, 503)
  assert.match(body.message, /^The list of keys can't be read, so no key counts/)
  const ours = JSON.parse(/^  keys\.json: \|\n((?:    .*\n)+)/m.exec(readFileSync(join(import.meta.dirname, '../../programs/by-hand.yaml'), 'utf8'))![1])
  for (const [person, lines] of Object.entries(ours) as [string, { id: string, key: string }[]][]) for (const line of lines) {
    assert.match(line.id, /^[A-Za-z0-9_-]{16,}$/, person)
    assert.equal(createPublicKey({ key: Buffer.from(line.key, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyDetails?.namedCurve, 'prime256v1', person)
  }
})

test('The key in wrong hands: it does nothing but these two things, each touch counts once, and Security is called', async () => {
  for (const act of ['start', 'read', undefined, 'constructor']) assert.deepEqual(await call('/v1/ask', { do: act, app: 'refunds' }), { status: 403, body: { message: 'This key can go back or stop. Nothing else.' } })
  assert.equal((await call('/v1/ask', { do: 'stop', app: 'openbao' })).status, 403)
  assert.equal((await call('/v1/ask', { do: 'stop', app: undefined })).status, 403)
  const no = async (touch: Touch, why: RegExp) => { const said = await call('/v1/do', touch); assert.equal(said.status, 403); assert.match(said.body.message, why); assert.match((await call('/v1/uses')).body.refused[0].why, why) }
  await no(stranger.touch(await press('stop')), /not on the list/)
  await no({ ...stranger.touch(await press('stop')), id: chloe.id }, /did not fit/)
  await no(chloe.touch('a question that nobody asked'), /answered already/)
  assert.deepEqual(Object.values(copies()), [0, 3, 1, 0], 'nothing has changed')
  const once = chloe.touch(await press('stop'))
  assert.equal((await call('/v1/do', once)).status, 200)
  await no(once, /answered already/)
  await until(async () => (await use())?.state.startsWith('stopped'))
  assert.match(lines, /EMERGENCY KEY refused/)
})

test('a touch counts only on our page, by a person who is there and showed a PIN, and for two minutes', () => {
  let now = 0
  const touches = new Touches(ORIGIN, () => now), keys = { 'chloe-dubois': [chloe.line] }, ask = () => touches.ask({ do: 'stop', app: 'refunds' })
  assert.deepEqual(touches.check(chloe.touch(ask()), keys), { person: 'chloe-dubois', act: { do: 'stop', app: 'refunds' } })
  for (const bent of [{ origin: 'http://evil.localhost' }, { host: 'evil.localhost' }, { flags: 1 }, { flags: 4 }, { type: 'webauthn.create' }, { crossOrigin: true }]) assert.throws(() => touches.check(chloe.touch(ask(), bent), keys), /did not fit/, JSON.stringify(bent))
  const bad = chloe.touch(ask()); assert.throws(() => touches.check({ ...bad, signature: stranger.touch('x').signature }, keys), /did not fit/)
  const late = chloe.touch(ask()); now = 120_001
  assert.throws(() => touches.check(late, keys), /minutes are over/)
  assert.throws(() => touches.check(chloe.touch(ask()), {}), /not on the list/, 'the line is gone, because the person left')
})

test('no call is moved to a version that does not start', async () => {
  const { finish, begin, appsIn } = await import('../cells.ts'), { kubernetes: real } = await import('../kube.ts')
  const kube = real(environment.KUBERNETES, environment.PASS_FILE)
  await stop()                     // here the test itself does the work of the program
  starts = false
  const one = await begin(kube, (await appsIn(kube)).find(a => a.app === 'refunds')!, 'back', 'chloe-dubois'), before = structuredClone(things.get(`/apis/gateway.networking.k8s.io/v1/namespaces/${CELL}/httproutes/refunds-api-public`).spec)
  assert.match(await finish(kube, one, 0), /does not start \(refunds-api, refunds-sender-next\)/)
  assert.deepEqual(things.get(`/apis/gateway.networking.k8s.io/v1/namespaces/${CELL}/httproutes/refunds-api-public`).spec, before)
  assert.equal(copies()['refunds-api-next'], 3, 'the other version goes on')
  await assert.rejects(begin(kube, (await appsIn(kube)).find(a => a.app === 'ledger')!, 'back', 'chloe-dubois'), /ledger has no version to go back to/)
  things.clear()
  await start()
})

test('what a restart cut off is finished by the next copy of the program', async () => {
  starts = false
  await call('/v1/do', chloe.touch(await press('back')))
  await until(() => copies()['refunds-api'] === 3)
  await stop()
  starts = true
  await start()
  await until(async () => (await use())?.state === 'back at the version before')
  assert.deepEqual(copies(), { 'refunds-api': 3, 'refunds-api-next': 0, 'refunds-sender': 0, 'refunds-sender-next': 1 })
})

test('it asks Kubernetes for no more than its role allows, and the page loads nothing from elsewhere', async () => {
  await call('/v1/do', chloe.touch(await press('stop'))); await until(async () => (await use())?.state.startsWith('stopped'))
  await call('/v1/do', chloe.touch(await press('back'))); await until(async () => (await use())?.state.startsWith('back'))
  assert.deepEqual([...asked].sort(), ['get apps deployments', 'get batch cronjobs', 'get batch jobs', 'get cilium.io ciliumenvoyconfigs', 'get core namespaces', 'get gateway.networking.k8s.io httproutes', 'patch apps deployments/scale', 'patch batch cronjobs', 'patch batch jobs', 'patch cilium.io ciliumenvoyconfigs', 'patch core namespaces', 'patch gateway.networking.k8s.io httproutes'])
  const page = await fetch(base), html = await page.text()
  assert.match(page.headers.get('content-security-policy')!, /default-src 'none'.*frame-ancestors 'none'/)
  assert.doesNotMatch(html, /https?:\/\/|style=|onclick/)
  for (const file of ['/page.js', '/page.css']) assert.equal((await fetch(base + file)).status, 200)
  assert.equal((await call('/v1/secrets')).status, 404)
})

test('a quiet connection is closed by the gateway and never by this program, so no touch meets a closing one', async () => {
  assert.equal((await fetch(`${base}/health`)).headers.get('keep-alive'), 'timeout=3900')
})
