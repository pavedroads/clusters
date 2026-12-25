import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { type TestContext, test } from 'node:test'
import { agreed, type Look } from '../agreed.ts'
import { Cluster } from '../cluster.ts'
import { Door, plain } from '../door.ts'
import { cluster } from './cluster.ts'

const TOOL = `store.pavedroads.internal/pavedroads/look@sha256:${'f4'.repeat(32)}`, DIGEST = TOOL.split('@')[1]
const approval = generateKeyPairSync('ec', { namedCurve: 'P-256' }), stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }), permitKey = approval.publicKey.export({ type: 'spki', format: 'pem' }) as string
const rules = { tool: TOOL, environments: ['production'], permitKey }

/** A permit as pave-approval makes it, right for Yuki's look unless `more` says otherwise. */
function permit(more: object = {}, key = approval.privateKey, type = 'https://pavedroads.dev/evidence/permit/v1', subject = DIGEST) {
  const now = Date.now(), predicate = { app: 'refunds', environment: 'production', person: 'yuki-tanaka', approvedBy: 'sofia-marques', record: 'R-1094', image: DIGEST, timestamp: new Date(now).toISOString(), end: new Date(now + 3_600_000).toISOString(), ...more }
  const text = Buffer.from(JSON.stringify({ _type: 'https://in-toto.io/Statement/v1', subject: [{ name: 'ghcr.io/pavedroads/look', digest: { sha256: subject.slice(7) } }], predicateType: type, predicate })), payloadType = 'application/vnd.in-toto+json'
  return { dsseEnvelope: { payload: text.toString('base64'), payloadType, signatures: [{ sig: sign('sha256', Buffer.concat([Buffer.from(`DSSEv1 ${payloadType.length} ${payloadType} ${text.length} `), text]), key).toString('base64') }] } }
}
const look = (more: Partial<Look> = {}): Look => ({ record: 'R-1094', app: 'refunds', environment: 'production', component: 'api', person: 'yuki-tanaka', permit: permit(), words: [], ...more })
const inSeconds = (seconds: number) => ({ timestamp: new Date(Date.now() - 1000).toISOString(), end: new Date(Date.now() + seconds * 1000).toISOString() })

/** Pave, the cluster and the door between them. */
async function world(t: TestContext, looks: Look[], more: Parameters<typeof cluster>[1] = {}) {
  const c = await cluster(t, more), said: any[] = [], lines: string[] = [], pave = { down: false, looks }
  const server = createServer(async (q, a) => {
    let body = ''; for await (const part of q) body += part
    if (pave.down) return void a.writeHead(503).end('{}')
    if (q.headers.authorization !== 'Bearer pass for pave') return void a.writeHead(401).end('{}')
    if (q.url === '/v1/looks') return void a.end(JSON.stringify(pave.looks))
    const one = pave.looks.find(l => q.url === `/v1/looks/${l.record}`), heard = JSON.parse(body)
    if (!one) return void a.writeHead(404).end('{}')
    said.push(heard)
    if (heard.number) one.words = one.words.filter(w => w.number !== heard.number)
    if (heard.over || heard.refused) pave.looks = pave.looks.filter(l => l !== one)
    a.end('{}')
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.close(); server.closeAllConnections() })
  const door = () => new Door({ ...rules, pave: `http://127.0.0.1:${(server.address() as any).port}`, pass: () => 'pass for pave', cluster: new Cluster(c.url, () => 'pass for cluster'), say: (_, text) => lines.push(text), quiet: 60, silence: 150, start: 2_000 })
  const go = async (one: Door, times = 1) => { for (let i = 0; i < times; i++) { await one.round(); await one.still() } }
  const type = (...words: string[]) => { const all = pave.looks[0].words; for (const word of words) all.push({ number: said.filter(s => s.number).length + all.length + 1, word }) }
  return { c, said, lines, pave, door, go, type }
}

test('Yuki looks for stuck refunds', async t => {
  const w = await world(t, [look()]), door = w.door()
  await w.go(door)
  assert.equal(w.said.length, 1); assert.equal(w.said[0].open, true)
  const [tool] = w.c.tools(), end = Date.parse(w.said[0].until) / 1000
  assert.equal(tool.copy, 'refunds-api-a', 'one copy that answers, and never the one that only a few customers get')
  assert.deepEqual(tool.spec, { name: `look-${end}`, image: TOOL, targetContainerName: 'main', stdin: true, securityContext: { runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } } }, 'exactly our tool, with nothing added')
  w.type('settings', 'lines'); await w.go(door)
  assert.deepEqual(w.said[1], { number: 1, lines: ['CARD_PROCESSOR_KEY = (hidden)', 'REFUND_WINDOW_DAYS = 120'] })
  assert.equal(w.said[2].number, 2); assert.match(w.said[2].lines[0], /pave app logs/)
  w.type('end'); await w.go(door)
  assert.deepEqual(w.said.slice(3), [{ number: 3, lines: ['This look is over.'] }, { over: 'end' }])
  assert.equal(w.c.runs(), 0)
  assert.ok(!w.c.asked.some(line => line.includes('/exec')), 'nothing but the tool itself ever starts')
  assert.ok(!JSON.stringify(w.lines).includes('120'), 'what somebody saw does not stand in our lines')
})

for (const [what, given, why] of [
  ['without a yes', () => look({ permit: undefined }), /^Nobody agreed to this look\. Ask once more: pave access request refunds --env production$/],
  ['with a yes of its own', () => look({ permit: permit({ approvedBy: 'yuki-tanaka' }) }), /^Nobody else agreed to this look/],
  ['with a yes that somebody else signed', () => look({ permit: permit({}, stranger.privateKey) }), /^The approval machine did not sign this yes/],
  ['with an old one', () => look({ permit: permit({ timestamp: new Date(Date.now() - 3_600_000).toISOString(), end: new Date(Date.now() - 100_000).toISOString() }) }), /^The time of this yes is over/],
  ['with the one for another app', () => look({ permit: permit({ app: 'payouts' }) }), /^This yes was given for another look/],
  ['with the one for staging', () => look({ permit: permit({ environment: 'staging' }) }), /^This yes was given for another look/],
  ['with the one for somebody else', () => look({ permit: permit({ person: 'leila-haddad' }) }), /^This yes was given for another look/],
  ['with the one of another record', () => look({ record: 'R-1095' }), /^This yes was given for another look/],
  ['with one for two hours', () => look({ permit: permit({ end: new Date(Date.now() + 7_200_000).toISOString() }) }), /^A look ends after an hour at most/],
  ['with one for another tool', () => look({ permit: permit({ image: `sha256:${'0'.repeat(64)}` }) }), /^This yes was not given for our tool/],
  ['with one that lay beside something else', () => look({ permit: permit({}, approval.privateKey, undefined, `sha256:${'0'.repeat(64)}`) }), /^This yes was not given for our tool/],
  ['with a permit for something else', () => look({ permit: permit({}, approval.privateKey, 'https://pavedroads.dev/evidence/ready/v1') }), /^The approval machine did not sign this yes/],
  ['into a place of another cluster', () => look({ environment: 'staging', permit: permit({ environment: 'staging' }) }), /^staging is not in this cluster/],
  ['into an app that does not run', () => look({ component: 'web' }), /^No copy of refunds\/web runs in production right now/],
] as [string, () => Look, RegExp][]) test(`no look ${what}`, async t => {
  const w = await world(t, [given()]), door = w.door()
  await w.go(door, 2)
  assert.equal(w.said.length, 1); assert.match(w.said[0].refused, why)
  assert.equal(w.c.tools().length, 0, 'nothing started')
})

test('the last check of the cluster says no too, and its sentence reaches Yuki', async t => {
  const w = await world(t, [look()], { refuse: 'SEC-01: nobody agreed to this look. Ask with: pave access request' })
  await w.go(w.door())
  assert.deepEqual(w.said, [{ refused: 'The last check of the cluster refused the tool. SEC-01: nobody agreed to this look. Ask with: pave access request' }])
})

test("after Yuki's hour: the last second closes it, and no word goes in after it", async t => {
  const w = await world(t, [look({ permit: permit(inSeconds(2.5)) })]), door = w.door()
  await w.go(door); w.type('settings'); await w.go(door)
  assert.equal(w.said.at(-1).number, 1)
  await new Promise(done => setTimeout(done, 2_600))
  w.type('settings'); await w.go(door)
  assert.deepEqual(w.said.slice(2), [{ over: 'time' }]); assert.equal(w.c.runs(), 0)
})

test('the door starts again in the middle of a look, and finds it', async t => {
  const w = await world(t, [look()])
  await w.go(w.door())
  for (const way of w.c.ways) way.destroy()
  w.type('settings'); const second = w.door(); await w.go(second)
  assert.equal(w.c.tools().length, 1, 'no second tool')
  assert.deepEqual(w.said.map(s => Object.keys(s)[0]), ['open', 'open', 'number'])
  for (const way of w.c.ways) way.destroy()
  await new Promise(done => setTimeout(done, 30)); w.type('settings'); await w.go(second)
  assert.equal(w.said.at(-1).lines.length, 2, 'a way that broke is opened once more')
})

test('while Pave is silent nothing can be written down, so the look ends', async t => {
  const w = await world(t, [look()]), door = w.door()
  await w.go(door); w.pave.down = true
  await assert.rejects(door.round()); assert.equal(w.c.runs(), 1, 'a short silence ends nothing')
  await new Promise(done => setTimeout(done, 200)); await assert.rejects(door.round())
  await new Promise(done => setTimeout(done, 400)); assert.equal(w.c.runs(), 0)
  w.pave.down = false; await w.go(door)
  assert.deepEqual(w.said.at(-1), { over: 'silence' })
})

test('Pave takes a look back, or the copy of the app stops', async t => {
  const back = await world(t, [look()]), one = back.door()
  await back.go(one); back.pave.looks = []; await back.go(one)
  await new Promise(done => setTimeout(done, 400)); assert.equal(back.c.runs(), 0)
  const gone = await world(t, [look()]), two = gone.door()
  await gone.go(two); gone.c.copies.splice(0); for (const way of gone.c.ways) way.destroy()
  await new Promise(done => setTimeout(done, 30)); await gone.go(two)
  assert.deepEqual(gone.said.at(-1), { over: 'gone' })
})

test("what an app wrote can't move a cursor, change a title or turn the words round", async t => {
  assert.equal(plain('a\x1b[2J\x1b]0;title\x07b\u202Ec\u200Bd\r\x9b31m'), 'a[2J]0;titlebcd31m')
  const w = await world(t, [look()], { settings: { 'BAD\x1b[31m\u202E': '1' } }), door = w.door()
  await w.go(door); w.type('settings'); await w.go(door)
  assert.deepEqual(w.said.at(-1).lines, ['BAD[31m = 1'])
})

test('a permit counts for exactly one look', () => {
  assert.equal(agreed(look(), rules), Math.floor(Date.parse(JSON.parse(Buffer.from(look().permit!['dsseEnvelope' as never]['payload'], 'base64').toString()).predicate.end) / 1000))
})
