import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { callersIn, whoIs } from '../callers.ts'
import { no, partnerPort, read, type Caller } from '../partners.ts'
import { replyOf } from '../pretend.ts'

const files = join(import.meta.dirname, 'partners'), folder = mkdtempSync(join(tmpdir(), 'outward-')), partners = join(folder, 'partners'), down = join(folder, 'down')
const caller = (app: string, environment = 'production', component = 'sender'): Caller => ({ app, environment, component })

/** What Cilium writes down about one program. */
const endpoint = (ip: string, app: string, environment: string, component: string) => ({ status: {
  networking: { addressing: [{ ipv4: ip }] },
  identity: { labels: [`k8s:io.cilium.k8s.namespace.labels.pavedroads.dev/app=${app}`, `k8s:io.cilium.k8s.namespace.labels.openriti.dev/environment=${environment}`, `k8s:pavedroads.dev/component=${component}`, 'k8s:pavedroads.dev/app=somebody-else'] },
} })

test('a partner has the port that the cell maker opens', () => {
  assert.deepEqual(['bank', 'card-processor', 'identity-check'].map(partnerPort), [24156, 25061, 29555])
})

test('a refusal says how to ask', () => {
  const all = read(files), bank = all.get('bank')!, cards = all.get('card-processor')!
  assert.equal(no(bank, caller('payouts'), ['business-name', 'account', 'amount']), undefined)
  assert.equal(no(bank, caller('payouts'), ['businessName', 'ACCOUNT', 'amount']), undefined, 'the way a word is written does not matter')
  assert.equal(no(bank, caller('refunds'), []), 'bank is not open to refunds. Ask Security: pave partner request bank --app refunds')
  assert.equal(no(cards, caller('refunds'), ['amount', 'token', 'customer']), 'refunds may send amount, token to card-processor, but not customer. Ask Security: pave partner request card-processor --app refunds')
  assert.match(no(bank, caller('payouts', 'development'), [])!, /^bank has no address for development/)
  assert.match(no(bank, undefined, [])!, /this caller is none/)
  assert.match(no(bank, caller('constructor'), [])!, /not open to constructor/)
})

test('a broken file holds up only its own partner', () => {
  const here = mkdtempSync(join(tmpdir(), 'partners-')), lines: string[] = []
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
  let time = 0, asked = 0, broken = false, list = [endpoint('10.1.0.1', 'payouts', 'staging', 'sender')]
  const who = whoIs(async () => { asked++; if (broken) throw new Error('silent'); return list }, () => time)
  assert.deepEqual(await who('::ffff:10.1.0.1'), caller('payouts', 'staging'))
  assert.equal(await who('10.1.0.2'), undefined)
  await Promise.all([who('10.1.0.1'), who('10.1.0.1')])
  assert.equal(asked, 1, 'a stranger who knocks all the time costs nothing')
  list = [endpoint('10.1.0.1', 'refunds', 'staging', 'sender')]; time = 5_001
  assert.equal((await who('10.1.0.1'))!.app, 'refunds', 'the address went to another app')
  broken = true; time = 200_000
  assert.equal((await who('10.1.0.1'))!.app, 'refunds', 'Kubernetes is silent for a while')
  time = 400_000
  await assert.rejects(who('10.1.0.1'))
  assert.equal(callersIn([{ status: {} }, {}]).size, 0)
})

test('A stranger looks for refunds: a signed reply of the card processor still comes in', () => {
  const cards = read(files).get('card-processor')!, asked = { method: 'POST', path: '/refunds', pass: 'the key of refunds' }, answer = { status: 201, body: { id: 'a1' } }
  const reply = replyOf(cards, caller('refunds', 'staging'), asked, answer)!
  assert.equal(reply.url, 'http://refunds.staging.pavedroads.localhost:7080/callbacks/card-processor')
  assert.equal(reply.signature, `sha256=${createHmac('sha256', 'the key of refunds').update(reply.body).digest('hex')}`)
  assert.equal(JSON.parse(reply.body).id, 'a1')
  assert.equal(replyOf(cards, caller('payments'), asked, answer), undefined, 'the partner may call refunds only')
  assert.equal(replyOf(cards, caller('refunds'), { ...asked, pass: undefined }, answer), undefined)
})

// From here on the whole program, with one address on this computer for each caller.
const ADDRESS = { payouts: '127.0.0.11', refunds: '127.0.0.12', 'merchant-app': '127.0.0.13', nobody: '127.0.0.14' }
let lines = ''
before(async () => {
  cpSync(files, partners, { recursive: true }); mkdirSync(down)
  const cluster = createServer((_, a) => a.end(JSON.stringify({ items: [endpoint(ADDRESS.payouts, 'payouts', 'production', 'sender'), endpoint(ADDRESS.refunds, 'refunds', 'staging', 'sender'), endpoint(ADDRESS['merchant-app'], 'merchant-app', 'production', 'web')] }))).listen(0, '127.0.0.1')
  await new Promise(done => cluster.once('listening', done))
  const child = spawn(process.execPath, ['main.ts'], { cwd: join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'inherit'], env: { PARTNERS: partners, DOWN: down, ENDPOINTS_URL: `http://127.0.0.1:${(cluster.address() as any).port}`, HEALTH_PORT: '0', LOOK_EVERY_MS: '100' } })
  child.stdout.on('data', d => { lines += d })
  process.on('exit', () => child.kill())
  for (let i = 0; i < 100 && !lines.includes('identity-check has the port'); i++) await new Promise(done => setTimeout(done, 50))
  cluster.unref(); child.unref(); (child.stdout as any).unref()
})
async function call(from: keyof typeof ADDRESS, partner: string, body?: unknown, headers: Record<string, string> = {}, path = '/payments'): Promise<{ status: number, body: any }> {
  return new Promise((done, failed) => {
    const q = request({ host: '127.0.0.1', port: partnerPort(partner), path, localAddress: ADDRESS[from], method: body === undefined ? 'GET' : 'POST', headers, agent: false }, async a => {
      let text = ''; for await (const part of a) text += part
      done({ status: a.statusCode!, body: JSON.parse(text) })
    }).on('error', failed)
    q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })
}

test('payouts pays a business through the bank, once', async () => {
  const payment = { 'business-name': 'The Harbour Café', account: '12345678', amount: '120.50' }
  const first = await call('payouts', 'bank', payment, { 'idempotency-key': 'k1' }), again = await call('payouts', 'bank', payment, { 'idempotency-key': 'k1' }), other = await call('payouts', 'bank', payment, { 'idempotency-key': 'k2' })
  assert.deepEqual([first.status, first.body.state, first.body.pretend], [201, 'accepted', true])
  assert.equal(again.body.id, first.body.id)
  assert.notEqual(other.body.id, first.body.id)
  assert.deepEqual(await call('payouts', 'bank', undefined, {}, `/payments/${first.body.id}`), { status: 200, body: { id: first.body.id, state: 'done', partner: 'bank', pretend: true } })
  assert.match(lines, /payouts\/sender in production called bank: 201.*"fields":\["business-name","account","amount"\]/)
  assert.ok(!lines.includes('12345678') && !lines.includes('Harbour'), 'a line never holds a value')
})

test('Somebody says they are refunds', async () => {
  const said = await call('merchant-app', 'card-processor', { amount: 1, token: 't' }, { 'x-forwarded-for': ADDRESS.refunds, 'x-app': 'refunds' })
  assert.deepEqual(said, { status: 403, body: { message: 'card-processor is not open to merchant-app. Ask Security: pave partner request card-processor --app merchant-app' } })
  assert.equal((await call('nobody', 'card-processor', {})).status, 403)
})

test('only the data that Security agreed to leaves us', async () => {
  assert.equal((await call('refunds', 'card-processor', { amount: 1, token: 't' })).status, 201)
  assert.match((await call('refunds', 'card-processor', { amount: 1, email: 'x' })).body.message, /but not email/)
  assert.match((await call('refunds', 'card-processor', undefined, {}, '/refunds?customer=7')).body.message, /but not customer/)
  assert.equal((await call('refunds', 'card-processor', 'amount=1')).status, 400)
  assert.equal((await call('refunds', 'card-processor', 'x'.repeat(100_001))).status, 413)
})

test('The card processor is down', async () => {
  writeFileSync(join(down, 'card-processor'), '')
  assert.deepEqual(await call('refunds', 'card-processor', { amount: 1 }), { status: 503, body: { message: 'card-processor does not answer.' } })
  assert.equal((await call('payouts', 'bank', {})).status, 201)
  rmSync(join(down, 'card-processor'))
})

test('Thieves at the card processor: closed within seconds, for one app or for all', async () => {
  const file = join(partners, 'card-processor.yaml'), text = readFileSync(file, 'utf8')
  const says = async (what: string) => { for (let i = 0; i < 50; i++) { if ((await call('refunds', 'card-processor', { amount: 1 })).body.message?.includes(what)) return true; await new Promise(done => setTimeout(done, 50)) } }
  writeFileSync(file, text.replace(/ {2}refunds:\n( {4}.*\n)+/, ''))
  assert.ok(await says('not open to refunds'))
  rmSync(file)
  assert.ok(await says('card-processor is closed for everybody.'))
})
