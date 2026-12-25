import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { callersIn, whoIs } from '../callers.ts'
import { Books } from '../books.ts'
import { mayCall, partnerPort, read, tooMuch, words, type Caller } from '../partners.ts'
import { answerAs } from '../pretend.ts'

/** A folder of its own. It is gone when the tests end. */
const made: string[] = [], fresh = (name: string) => { made.push(mkdtempSync(join(tmpdir(), name))); return made.at(-1)! }
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

const files = join(import.meta.dirname, 'partners'), folder = fresh('outward-'), partners = join(folder, 'partners'), down = join(folder, 'down')
const caller = (app: string, environment = 'production', component = 'sender'): Caller => ({ app, environment, component })

/** What Cilium writes down about one program. */
const endpoint = (ip: string, app: string, environment: string, component: string) => ({ status: {
  networking: { addressing: [{ ipv4: ip }] },
  identity: { labels: [`k8s:io.cilium.k8s.namespace.labels.pavedroads.dev/app=${app}`, `k8s:io.cilium.k8s.namespace.labels.openriti.dev/environment=${environment}`, `k8s:pavedroads.dev/component=${component}`, 'k8s:pavedroads.dev/app=somebody-else', 'k8s:io.kubernetes.pod.namespace=dp-1'] },
} })

test('a partner has the port that the cell maker opens', () => {
  assert.deepEqual(['bank', 'card-processor', 'identity-check'].map(partnerPort), [24156, 25061, 29555])
})

test('a refusal says how to ask', () => {
  const all = read(files), bank = all.get('bank')!, cards = all.get('card-processor')!
  assert.equal(mayCall(bank, caller('payouts')), undefined)
  assert.equal(mayCall(bank, caller('refunds')), 'bank is not open to refunds. Ask Security: pave partner request bank --app refunds')
  assert.match(mayCall(bank, caller('payouts', 'development'))!, /^bank has no address for development/)
  assert.match(mayCall(bank, undefined)!, /this caller is none/)
  assert.match(mayCall(bank, caller('constructor'))!, /not open to constructor/)
  assert.equal(tooMuch(bank, caller('payouts'), ['businessName', 'ACCOUNT', 'amount', 'day']), undefined, 'the way a word is written does not matter')
  assert.equal(tooMuch(cards, caller('refunds'), ['amount', 'token', 'customer']), 'refunds may send amount, token to card-processor, but not customer. Ask Security: pave partner request card-processor --app refunds')
})

test('a word is found however deep it lies', () => {
  assert.deepEqual(words({ day: '2026-12-28', payouts: [{ account: '1', amount: 2 }, { account: '3', 'Jane Smith': {} }] }), ['day', 'payouts', 'account', 'amount', 'Jane Smith'])
  assert.deepEqual(words({ payouts: ['Jane Smith'] }), ['payouts', 'a value without a word'])
  assert.deepEqual(words(['Jane Smith']), ['a value without a word'])
})

test('a broken file holds up only its own partner', () => {
  const here = fresh('partners-'), lines: string[] = []
  cpSync(files, here, { recursive: true })
  const good = read(here)
  writeFileSync(join(here, 'bank.yaml'), 'kind: Partner\nname: bank\nopenTo: {refunds: }\n')
  writeFileSync(join(here, 'new.yaml'), '{')
  rmSync(join(here, 'identity-check.yaml'))
  const now = read(here, good, line => lines.push(line))
  assert.deepEqual([...now.keys()], ['bank', 'card-processor'], 'a file that is gone closes its partner')
  assert.deepEqual(now.get('bank'), good.get('bank'))
  assert.deepEqual(lines.map(l => l.split(' ')[0]), ['partners/bank.yaml', 'partners/new.yaml'])
})

test('who calls is what the cluster says, and an old answer does not count for long', async () => {
  let time = 0, asked = 0, broken = false, list = [endpoint('192.0.2.1', 'payouts', 'staging', 'sender')]
  const who = whoIs(async () => { asked++; if (broken) throw new Error('silent'); return list }, () => time)
  assert.deepEqual(await who('::ffff:192.0.2.1'), caller('payouts', 'staging'))
  assert.equal(await who('192.0.2.2'), undefined)
  await Promise.all([who('192.0.2.1'), who('192.0.2.1')])
  assert.equal(asked, 1, 'a stranger who knocks all the time costs nothing')
  list = [endpoint('192.0.2.1', 'refunds', 'staging', 'sender')]; time = 5_001
  assert.deepEqual(await who('192.0.2.1'), caller('refunds', 'staging'), 'the address went to another app')
  broken = true; time = 200_000
  assert.deepEqual(await who('192.0.2.1'), caller('refunds', 'staging'), 'Kubernetes is silent for a while')
  time = 400_000
  await assert.rejects(who('192.0.2.1'))
  const addressing = [{ ipv4: '192.0.2.3' }]
  assert.equal(callersIn([{ status: {} }, {}, { status: { networking: { addressing } } }, { status: { networking: { addressing }, identity: { labels: ['reserved:init'] } } }]).size, 0, 'a program that has just started')
  assert.equal(callersIn([{ status: { networking: { addressing }, identity: { labels: ['k8s:io.kubernetes.pod.namespace=kube-system'] } } }]).get('192.0.2.3'), 'no app')
})

// From here on the whole program, with one address on this computer for each caller, and a door that takes the replies for refunds.
const ADDRESS = { payouts: '127.0.0.11', refunds: '127.0.0.12', payments: '127.0.0.13', 'merchant-app': '127.0.0.14', nobody: '127.0.0.15', other: '127.0.0.16', silent: '127.0.0.17' }, KEY = 'the key of this app, invented'
const books = join(folder, 'books.jsonl'), replies: { host?: string, path?: string, signature: string, body: string }[] = []
let lines = '', child: ChildProcess, environment: Record<string, string>
async function start() {
  lines = ''
  child = spawn(process.execPath, ['main.ts'], { cwd: join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'inherit'], env: environment })
  child.stdout!.on('data', d => { lines += d })
  await until(() => lines.includes('identity-check has the port'))
}
async function until(good: () => unknown) { for (let i = 0; i < 200 && !await good(); i++) await new Promise(done => setTimeout(done, 25)); assert.ok(await good(), good.toString()) }
before(async () => {
  cpSync(files, partners, { recursive: true }); mkdirSync(down)
  const cluster = createServer((_, a) => a.end(JSON.stringify({ items: [{ status: { networking: { addressing: [{ ipv4: ADDRESS.other }] }, identity: { labels: ['k8s:io.kubernetes.pod.namespace=kube-system'] } } }, endpoint(ADDRESS.payouts, 'payouts', 'production', 'payout-file'), endpoint(ADDRESS.silent, 'refunds', 'staging', 'sender'), endpoint(ADDRESS.refunds, 'refunds', 'production', 'sender'), endpoint(ADDRESS.payments, 'payments', 'production', 'api'), endpoint(ADDRESS['merchant-app'], 'merchant-app', 'production', 'web')] }))).listen(0, '127.0.0.1')
  // refunds in staging takes a call and never answers.
  const door = createServer(async (q, a) => { if (q.headers.host!.startsWith('refunds.staging.')) return; let body = ''; for await (const part of q) body += part; const first = !replies.length; replies.push({ host: q.headers.host, path: q.url, signature: String(q.headers['partner-signature']), body }); a.writeHead(first ? 503 : 204).end() }).listen(0, '127.0.0.1')
  await Promise.all([cluster, door].map(s => new Promise(done => s.once('listening', done))))
  environment = { PARTNERS: partners, DOWN: down, BOOKS: books, ENDPOINTS_URL: `http://127.0.0.1:${(cluster.address() as any).port}`, HEALTH_PORT: '0', LOOK_EVERY_MS: '100', REPLY_AFTER_MS: '300', TRY_AGAIN_MS: '100', DOOR: `127.0.0.1:${(door.address() as any).port}` }
  await start()
})
after(() => { child.kill('SIGKILL'); setTimeout(() => process.exit(), 200) })

let turn = 0
async function call(from: keyof typeof ADDRESS, partner: string, what: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number, body: any }> {
  const [method, path] = what.split(' ')
  return new Promise((done, failed) => {
    const q = request({ host: '127.0.0.1', port: partnerPort(partner), path, localAddress: ADDRESS[from], method, headers: { authorization: `Bearer ${KEY}`, 'idempotency-key': `k${turn++}`, ...headers }, agent: false }, async a => {
      let text = ''; for await (const part of a) text += part
      done({ status: a.statusCode!, body: JSON.parse(text) })
    }).on('error', failed)
    q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })
}
const charge = (amount: number, token = 'tok_ok_1') => ({ amount, currency: 'GBP', token, reference: 'pay_1' })
const balance = async () => (await call('payouts', 'bank', 'GET /balance')).body.balance

test('The books match: charges, refunds and payouts move the money at the bank, once', async () => {
  const first = await call('payments', 'card-processor', 'POST /charges', charge(5000), { 'idempotency-key': 'once' }), again = await call('payments', 'card-processor', 'POST /charges', charge(5000), { 'idempotency-key': 'once' })
  assert.equal(first.status, 201); assert.equal(first.body.state, 'taken'); assert.match(first.body.charge, /^ch_[0-9a-f]{16}$/)
  assert.deepEqual(again, { status: 200, body: first.body })
  assert.equal((await call('payments', 'card-processor', 'POST /charges', charge(4000), { 'idempotency-key': 'once' })).status, 409)
  assert.equal((await call('payments', 'card-processor', 'POST /charges', charge(700, 'tok_declined_1'))).body.state, 'declined')
  assert.equal(await balance(), 5000)
  const payouts = { day: '2026-12-28', payouts: [{ 'business-name': 'The Harbour Café (invented)', account: '12345678', amount: 1200 }, { 'business-name': 'Corner Café (invented)', account: '87654321', amount: 300 }] }
  assert.deepEqual(await call('payouts', 'bank', 'POST /payout-files', payouts), { status: 202, body: { taken: 2 } })
  assert.equal(await balance(), 3500)
  assert.match(lines, /payouts\/payout-file in production called bank: 202.*"fields":\["day","payouts","business-name","account","amount"\]/)
  assert.ok(!/12345678|Harbour|tok_|invented/.test(lines), 'a line never holds a value')
})

test('The card processor replies later, signed, and tries again when nobody answers', async () => {
  const refund = (amount: number, reference: string) => ({ amount, currency: 'GBP', token: 'ch_0123456789abcdef', reference }), had = await balance()
  assert.deepEqual(await call('refunds', 'card-processor', 'POST /refunds', refund(500, 'ref_1')), { status: 202, body: { state: 'pending' } })
  await until(() => replies.length === 2)
  const { host, path, signature, body } = replies[1], [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature)!
  assert.deepEqual([host, path, JSON.parse(body)], ['refunds.production.pavedroads.localhost:7080', '/callbacks/card-processor', { reference: 'ref_1', state: 'paid' }])
  assert.equal(v1, createHmac('sha256', KEY).update(`${t}.${body}`).digest('hex'))
  assert.ok(Math.abs(Date.now() / 1000 - Number(t)) < 5)
  await call('refunds', 'card-processor', 'POST /refunds', refund(1013, 'ref_2'))
  await until(() => replies.length === 3)
  assert.deepEqual(JSON.parse(replies[2].body), { reference: 'ref_2', state: 'failed' })
  assert.equal(await balance(), had - 500, 'a refund that failed moves nothing')
})

test('Whoever did not hear the reply asks again, and hears it once more. No money moves twice', async () => {
  const asked = { amount: 200, currency: 'GBP', token: 'ch_0123456789abcdef', reference: 'ref_again' }, had = await balance(), before = replies.length
  for (const turn of [1, 2]) {
    assert.deepEqual(await call('refunds', 'card-processor', 'POST /refunds', asked, { 'idempotency-key': 'again' }), { status: 202, body: { state: 'pending' } })
    await until(() => replies.length === before + turn)
    assert.deepEqual(JSON.parse(replies.at(-1)!.body), { reference: 'ref_again', state: 'paid' })
  }
  assert.equal(await balance(), had - 200)
})

test('Ten thousand card payments later the bank still knows its file', () => {
  const file = join(fresh('books-'), 'books.jsonl'), here = new Books(file), who = caller('payouts'), cards = read(files).get('card-processor')!, bank = read(files).get('bank')!
  const pay = (key: string, books: Books) => answerAs(cards, caller('payments'), { method: 'POST', path: '/charges', said: charge(100), key, pass: KEY }, books)
  const send = (books: Books) => answerAs(bank, who, { method: 'POST', path: '/payout-files', said: { day: '2026-12-28', payouts: [{ account: '1', amount: 5000 }] }, key: '2026-12-28.json', pass: KEY }, books)
  const back = (books: Books) => answerAs(cards, caller('refunds'), { method: 'POST', path: '/refunds', said: { amount: 300, token: 'ch_1' }, key: 'ref_1', pass: KEY }, books)
  send(here); back(here)
  for (let n = 0; n < 10_010; n++) pay(`pay_${n}`, here)
  assert.ok(here.answers.size <= 10_002)
  for (const books of [here, new Books(file)]) {
    const had = books.sums.get('production')
    send(books); back(books)
    assert.equal(books.sums.get('production'), had, 'also after a restart')
  }
})

test('a restart changes nothing: the sums, the answers and the replies that are still owed', async () => {
  const had = await balance(), asked = { amount: 100, currency: 'GBP', token: 'ch_0123456789abcdef', reference: 'ref_3' }, before = replies.length
  await call('refunds', 'card-processor', 'POST /refunds', asked, { 'idempotency-key': 'over the restart' })
  child.kill('SIGKILL'); await new Promise(done => child.once('exit', done))
  assert.ok(!readFileSync(books, 'utf8').includes(KEY), 'the key of an app is never written down')
  appendFileSync(books, '{"key": "cut o')
  await start()
  assert.equal(await balance(), had - 100)
  assert.deepEqual(await call('refunds', 'card-processor', 'POST /refunds', asked, { 'idempotency-key': 'over the restart' }), { status: 202, body: { state: 'pending' } })
  assert.equal(await balance(), had - 100)
  await until(() => replies.length === before + 1)
  assert.equal(JSON.parse(replies.at(-1)!.body).reference, 'ref_3')
})

test('A slow card, and a business that is not real', async () => {
  const started = Date.now()
  assert.equal((await call('payments', 'card-processor', 'POST /charges', charge(1, 'tok_slow_1'))).body.state, 'taken')
  assert.ok(Date.now() - started >= 1_990)
  const business = (number: string) => ({ name: 'Corner Café (invented)', address: '1 Nowhere Lane (invented)', 'company-number': number })
  assert.deepEqual(await call('merchant-app', 'identity-check', 'POST /checks', business('INV-00001')), { status: 200, body: { state: 'real' } })
  assert.deepEqual(await call('merchant-app', 'identity-check', 'POST /checks', business('INV-00009')), { status: 200, body: { state: 'not-found' } })
})

test('Somebody says they are refunds', async () => {
  const said = await call('merchant-app', 'card-processor', 'POST /refunds', { amount: 1 }, { 'x-forwarded-for': ADDRESS.refunds, 'x-app': 'refunds' })
  assert.deepEqual(said, { status: 403, body: { message: 'card-processor is not open to merchant-app. Ask Security: pave partner request card-processor --app merchant-app' } })
  assert.deepEqual(await call('other', 'card-processor', 'POST /refunds', {}), { status: 403, body: { message: 'Only an app of ours reaches card-processor, and this caller is none.' } })
  assert.deepEqual(await call('nobody', 'card-processor', 'POST /refunds', {}), { status: 503, body: { message: `We can't see yet who is calling. Try again in a second.` } }, 'a job that has just started asks again after 503, and never after 403')
})

test('only the data that Security agreed to leaves us', async () => {
  const more = await call('payments', 'card-processor', 'POST /charges', { ...charge(1), email: 'x' })
  assert.equal(more.status, 422); assert.match(more.body.message, /but not email/)
  assert.match((await call('payments', 'card-processor', 'GET /charges?customer=7')).body.message, /but not customer/)
  assert.match((await call('payouts', 'bank', 'POST /payout-files', { payouts: [{ amount: 1, address: 'x' }] })).body.message, /but not address/)
})

test('a call that makes no sense is told so', async () => {
  const says = async (status: number, body: unknown, headers = {}, what = 'POST /charges') => assert.equal((await call('payments', 'card-processor', what, body, headers)).status, status)
  await says(401, charge(1), { authorization: '' }); await says(401, charge(1), { authorization: 'Bearer wrong' })
  await says(400, charge(1), { 'idempotency-key': '' }); await says(400, charge(1.5)); await says(400, charge(-1)); await says(400, 'amount=1'); await says(400, '"Jane"')
  await says(413, 'x'.repeat(100_001)); await says(404, charge(1), {}, 'POST /elsewhere')
})

test('An address that nobody can read is told so, and the way out stays open for everybody else', async () => {
  const raw = await new Promise<string>((done, no) => {
    let said = ''
    const line = connect(partnerPort('card-processor'), '127.0.0.1', () => line.write('GET // HTTP/1.1\r\nhost: here\r\nconnection: close\r\n\r\n'))
    line.on('data', d => { said += d }).on('end', () => done(said)).on('error', no)
  })
  assert.match(raw, /^HTTP\/1\.1 400 [^]*Nobody can read this address/)
  assert.equal((await call('payments', 'card-processor', 'POST /charges', charge(100))).status, 201)
})

test('An app that takes a reply and never answers holds up only itself', async () => {
  const refund = (reference: string) => ({ amount: 100, currency: 'GBP', token: 'ch_0123456789abcdef', reference }), at = Date.now()
  for (const reference of ['ref_a', 'ref_b', 'ref_c']) await call('silent', 'card-processor', 'POST /refunds', refund(reference))
  await call('refunds', 'card-processor', 'POST /refunds', refund('ref_quick'))
  await until(() => replies.some(r => r.body.includes('ref_quick')))
  assert.ok(Date.now() - at < 3_000, 'not after the five seconds that each silent one takes')
})

test('The card processor is down', async () => {
  writeFileSync(join(down, 'card-processor'), '')
  assert.deepEqual(await call('payments', 'card-processor', 'POST /charges', charge(1)), { status: 503, body: { message: 'card-processor does not answer.' } })
  assert.equal((await call('payouts', 'bank', 'GET /balance')).status, 200)
  rmSync(join(down, 'card-processor'))
})

test('Thieves at the card processor: closed within seconds, for one app or for all', async () => {
  const file = join(partners, 'card-processor.yaml'), text = readFileSync(file, 'utf8')
  const says = (what: string) => async () => (await call('refunds', 'card-processor', 'POST /refunds', { amount: 1 })).body.message?.includes(what)
  writeFileSync(file, text.replace(/ {2}refunds:\n( {4}.*\n)+/, ''))
  await until(says('not open to refunds'))
  rmSync(file)
  await until(says('card-processor is closed for everybody.'))
})
