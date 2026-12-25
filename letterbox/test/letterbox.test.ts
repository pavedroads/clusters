import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, after, test } from 'node:test'
import { agreed, type Letter } from '../agreed.ts'
import { round, type Settings } from '../round.ts'
import { digestOf, open, seal, type Place } from '../seal.ts'

/** A folder of its own. It is gone when the tests end. */
const made: string[] = [], fresh = (name: string) => { made.push(mkdtempSync(join(tmpdir(), name))); return made.at(-1)! }
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

const VALUE = 'sk-value-that-nobody-may-see'
const pem = (key: KeyObject, type: 'spki' | 'pkcs8') => key.export({ type, format: 'pem' }) as string
const pair = () => { const { publicKey, privateKey } = generateKeyPairSync('x25519'); return { open: pem(publicKey, 'spki'), own: pem(privateKey, 'pkcs8') } }
const box = pair(), approval = generateKeyPairSync('ec', { namedCurve: 'P-256' }), stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const place = (environment: string, more: Partial<Place> = {}): Place => ({ environment, app: 'refunds', component: 'sender', name: 'CARD_PROCESSOR_KEY', ...more })

function letter(record: string, environment: string, more: Partial<Letter> = {}): Letter {
  const { environment: _, ...where } = place(environment)
  return { record, ...where, sealed: seal(VALUE, box.open, place(environment)), ...more }
}

/** A permit as pave-approval makes it, right for this letter unless `more` says otherwise. */
function permit(l: Letter, more: object = {}, key = approval.privateKey, type = 'https://pavedroads.dev/evidence/permit/v1') {
  const digest = digestOf(l.sealed), now = Date.now()
  const predicate = { app: l.app, environment: 'production', secret: `${l.component}/${l.name}`, sealed: digest, record: l.record, approvedBy: 'owen-price', timestamp: new Date(now).toISOString(), end: new Date(now + 600_000).toISOString(), ...more }
  const text = Buffer.from(JSON.stringify({ _type: 'https://in-toto.io/Statement/v1', subject: [{ name: `ghcr.io/pavedroads/${l.app}`, digest: { sha256: digest.slice(7) } }], predicateType: type, predicate }))
  const payloadType = 'application/vnd.in-toto+json', bytes = Buffer.concat([Buffer.from(`DSSEv1 ${payloadType.length} ${payloadType} ${text.length} `), text])
  return { dsseEnvelope: { payload: text.toString('base64'), payloadType, signatures: [{ sig: sign('sha256', bytes, key).toString('base64') }] } }
}

/** Pave and OpenBao in one small server. The shelf can be written and not read, as in the cluster. */
async function world(t: TestContext, letters: Letter[]) {
  const shelf: Record<string, Record<string, string>> = { 'refunds/api': { OTHER: 'stays' } }, answers: Record<string, any> = {}, lines: string[] = [], trouble = { pave: 0, shelves: 0 }
  const server = createServer(async (q, a) => {
    let body = ''; for await (const part of q) body += part
    const end = (code: number, said?: unknown) => a.writeHead(code, { 'content-type': 'application/json' }).end(said === undefined ? '' : JSON.stringify(said)), said = body ? JSON.parse(body) : undefined
    if (q.url === '/v1/letters') return q.headers.authorization === 'Bearer pass for pave' ? end(200, letters.filter(l => !answers[l.record])) : end(401)
    if (q.url!.startsWith('/v1/letters/')) { if (trouble.pave-- > 0) return end(503); assert.ok(q.headers['idempotency-key']); answers[q.url!.slice(12)] = said; return end(200, {}) }
    if (trouble.shelves-- > 0) return end(503)
    if (q.url === '/v1/auth/kubernetes/login') return said.jwt === 'pass for shelves' ? end(200, { auth: { client_token: said.role } }) : end(403)
    const at = /^\/v1\/(\w+)\/data\/(.+)$/.exec(q.url!)
    if (!at || q.headers['x-vault-token'] !== `write-${at[1]}`) return end(403)
    if (q.method === 'PATCH' && !shelf[at[2]]) return end(404)
    if (q.method === 'POST' && shelf[at[2]]) return end(400)
    shelf[at[2]] = { ...shelf[at[2]], ...said.data }
    end(200, {})
  }).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => { server.close(); server.closeAllConnections() })
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  const settings = (environment: string): Settings => ({ environment, pave: url, shelves: url, passFor: whom => `pass for ${whom}`, key: box.own, permitKey: pem(approval.publicKey, 'spki'), say: (_, text) => lines.push(text) })
  return { shelf, answers, lines, trouble, url, settings }
}

test('a value sealed for one place opens there and nowhere else', () => {
  const sealed = seal('gr€en\n', box.open, place('staging'))
  assert.equal(open(sealed, box.own, place('staging')), 'gr€en\n')
  assert.notEqual(seal('gr€en\n', box.open, place('staging')), sealed, 'the same value never looks the same twice')
  for (const other of [place('production'), place('staging', { app: 'payouts' }), place('staging', { component: 'api' }), place('staging', { name: 'OTHER' })]) assert.throws(() => open(sealed, box.own, other))
  assert.throws(() => open(sealed, pair().own, place('staging')))
  const changed = Buffer.from(sealed, 'base64url'); changed[50] ^= 1
  assert.throws(() => open(changed.toString('base64url'), box.own, place('staging')))
  assert.throws(() => open('', box.own, place('staging')))
})

test('Leila sets a key for staging', async t => {
  const w = await world(t, [letter('R-1', 'staging'), letter('R-2', 'staging', { component: 'api', sealed: seal('second', box.open, place('staging', { component: 'api' })) })])
  await round(w.settings('staging'), new Map())
  assert.deepEqual(w.answers, { 'R-1': { done: true }, 'R-2': { done: true } }, 'one person is enough outside production')
  assert.deepEqual(w.shelf, { 'refunds/sender': { CARD_PROCESSOR_KEY: VALUE }, 'refunds/api': { OTHER: 'stays', CARD_PROCESSOR_KEY: 'second' } })
  assert.ok(!w.lines.join().includes(VALUE) && !JSON.stringify(w.answers).includes(VALUE), 'the value stands in no line and no record')
})

test('A new key from the card processor', async t => {
  const l = letter('R-1077', 'production')
  const w = await world(t, [{ ...l, permit: permit(l) }])
  await round(w.settings('production'), new Map())
  assert.deepEqual(w.answers, { 'R-1077': { done: true } })
  assert.equal(w.shelf['refunds/sender'].CARD_PROCESSOR_KEY, VALUE)
})

test('production takes a value only with a yes for exactly this value', async t => {
  const l = letter('R-1077', 'production'), hour = 3_600_000, at = (ms: number) => new Date(Date.now() + ms).toISOString()
  const cases: [string, unknown, RegExp][] = [
    ['without a permit', undefined, /Nobody agreed/],
    ['with an old permit', permit(l, { timestamp: at(-hour), end: at(-hour + 600_000) }), /has ended/],
    ['with a permit that lasts longer than ten minutes', permit(l, { end: at(hour) }), /has ended/],
    ['with a permit dated ahead', permit(l, { timestamp: at(24 * hour), end: at(24 * hour + 600_000) }), /dated ahead/],
    ['with a permit without a date', permit(l, { timestamp: undefined }), /dated ahead/],
    ['with a permit without an end', permit(l, { end: undefined }), /has ended/],
    ['for another value', permit({ ...l, sealed: letter('R-1077', 'production').sealed }), /another value/],
    ['for another app', permit(l, { app: 'payouts' }), /another secret/],
    ['for another name', permit(l, { secret: 'sender/OTHER' }), /another secret/],
    ['for staging', permit(l, { environment: 'staging' }), /another secret/],
    ['for another record', permit(l, { record: 'R-1' }), /another secret/],
    ['signed by somebody else', permit(l, {}, stranger.privateKey), /did not sign/],
    ['that is another kind of statement', permit(l, {}, approval.privateKey, 'https://pavedroads.dev/evidence/ready/v1'), /did not sign/],
    ['that is no permit at all', 'nonsense', /did not sign/],
  ]
  for (const [what, paper, why] of cases) {
    const w = await world(t, [{ ...l, permit: paper }])
    await round(w.settings('production'), new Map())
    assert.match(w.answers['R-1077'].refused, why, what)
    assert.equal(w.shelf['refunds/sender'], undefined, what)
    assert.ok(!(w.lines.join() + JSON.stringify(w.answers)).includes(VALUE), what)
  }
})

test('the permit that security-guardrails makes is the one we read', () => {
  const { publicKey, sealed, permit } = JSON.parse(readFileSync(join(import.meta.dirname, 'permit.example.json'), 'utf8'))
  const { environment: _, ...where } = place('production'), l = { record: 'R-1077', ...where, sealed, permit }
  agreed(l, place('production'), publicKey, new Date('2026-12-25T10:09:59Z'))
  agreed({ ...l, permit: JSON.stringify(permit) }, place('production'), publicKey, new Date('2026-12-25T10:00:00Z'))
  assert.throws(() => agreed(l, place('production'), publicKey, new Date('2026-12-25T10:10:00Z')), /has ended\. Set it once more/)
  assert.throws(() => agreed(l, place('production'), publicKey, new Date('2026-12-25T10:10:00Z'), new Date('2026-12-25T10:05:00Z')), /may be in use already\. To be sure, set it once more: pave secret set /, 'it was started anew after the yes, so it can not know')
})

test('Staging asks for a password of production', async t => {
  const w = await world(t, [letter('R-3', 'production')])
  await round(w.settings('staging'), new Map())
  assert.match(w.answers['R-3'].refused, /sealed for another place/)
  assert.equal(w.shelf['refunds/sender'], undefined)
})

test('nothing gets onto our own shelf or beside the shelves', async t => {
  for (const more of [{ app: 'platform', component: 'copies' }, { app: '..' }, { component: 'a/b' }, { name: 'id?x' }]) {
    const w = await world(t, [letter('R-4', 'staging', more)])
    await round(w.settings('staging'), new Map())
    assert.match(w.answers['R-4'].refused, /no secret of an app/)
  }
})

test('while something is down the letter waits, and is opened once', async t => {
  const w = await world(t, [letter('R-5', 'staging')]), told = new Map(), s = w.settings('staging')
  w.trouble.shelves = 1
  await round(s, told)
  assert.deepEqual([w.answers, w.shelf['refunds/sender']], [{}, undefined])
  w.trouble.pave = 1
  await round(s, told)
  assert.deepEqual(w.answers, {}, 'Pave did not hear us')
  delete w.shelf['refunds/sender']
  await round(s, told)
  assert.deepEqual([w.answers, w.shelf['refunds/sender']], [{ 'R-5': { done: true } }, undefined], 'only the answer is sent again')
  await round(s, told)
  assert.equal(told.size, 0)
})

test('the whole program: a new key for permits counts without a restart', async t => {
  const l = letter('R-6', 'production'), letters = [{ ...l, permit: permit(l) }], w = await world(t, letters), folder = fresh('letterbox-')
  for (const [name, text] of [['pave', 'pass for pave\n'], ['shelves', 'pass for shelves\n'], ['key', box.own], ['permit.pub', pem(approval.publicKey, 'spki')]]) writeFileSync(join(folder, name), text)
  const child = spawn(process.execPath, ['main.ts'], { cwd: join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'inherit'], env: { ENVIRONMENT: 'production', PAVE: w.url, SHELVES: w.url, PASSES: folder, KEY_FILE: join(folder, 'key'), PERMIT_KEY_FILE: join(folder, 'permit.pub'), EVERY_MS: '50' } })
  t.after(() => child.kill())
  let said = ''; child.stdout.on('data', d => { said += d })
  for (let i = 0; i < 100 && !w.answers['R-6']; i++) await new Promise(done => setTimeout(done, 50))
  assert.deepEqual(w.answers['R-6'], { done: true }, said)
  assert.match(said, /"level":"info","text":"R-6: CARD_PROCESSOR_KEY of refunds\/sender in production is on its shelf"/)
  assert.ok(!said.includes(VALUE))
  // The approval machine has a new key now, and the old one says nothing any more.
  writeFileSync(join(folder, 'permit.pub'), pem(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, 'spki'))
  const next = letter('R-7', 'production')
  await new Promise(done => setTimeout(done, 100))
  letters.push({ ...next, permit: permit(next) })
  for (let i = 0; i < 100 && !w.answers['R-7']; i++) await new Promise(done => setTimeout(done, 50))
  assert.match(w.answers['R-7']?.refused, /The approval machine did not sign this yes/, said)
})
