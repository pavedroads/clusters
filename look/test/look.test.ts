import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { connections, endOf, files, health, mayShow, memory, settings, shown } from '../look.ts'

/** A folder of its own. It is gone when the tests end. */
const made: string[] = [], fresh = (name: string) => { made.push(mkdtempSync(join(tmpdir(), name))); return made.at(-1)! }
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

const program = join(import.meta.dirname, '../main.ts')
/** A folder like /proc/1, as an app in a cell has it. */
function proc(environment: object, tcp: string[] = []) {
  const at = fresh('look-'); mkdirSync(join(at, 'net')); mkdirSync(join(at, 'root/tmp/reports'), { recursive: true }); mkdirSync(join(at, 'root/sys/fs/cgroup'), { recursive: true })
  writeFileSync(join(at, 'environ'), Object.entries(environment).map(([k, v]) => `${k}=${v}\0`).join(''))
  writeFileSync(join(at, 'net/tcp'), ['  sl  local_address rem_address   st', ...tcp.map((line, i) => `   ${i}: ${line} 00000000:00000000`)].join('\n'))
  return at
}

test('Yuki looks inside refunds: settings, but no secret', () => {
  const secrets = {
    CARD_PROCESSOR_KEY: 'short', DB_PASSWORD: 'x', AUTHORIZATION: 'Basic 1', LICENCE: 'lic_live_51HqLyjWDarjtT1zdp7dc', PARTNER: 'aZbYcXdWeVfUgThSiRjQ', ACCOUNT: '550e8400-e29b-41d4-a716-446655440000', VOUCHER: 'A1B2-C3D4-E5F6-A7B8',
    CARD: '4111 1111 1111 1111', PAPER: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----', JSON: '{"password":"hunter2"}', SUPPORT: 'somebody@shop.example', WEBHOOK_URL: 'https://hooks.example/services/T0AB12CD34/B0AB12CD34/XyZ123abc456',
  }
  for (const [name, value] of Object.entries(secrets)) assert.ok(!shown(name, value).includes(value), `${name} shows its value`)
  assert.equal(shown('WEBHOOK_URL', secrets.WEBHOOK_URL), 'https://hooks.example/(hidden)')
  assert.equal(shown('DB_URL', 'postgresql://app:hunter2@db-pooler.refunds.example:5432/app?sslmode=require&password=hunter2'), 'postgresql://(hidden)@db-pooler.refunds.example:5432/app(hidden)')
  const plain = { PORT: '8080', REFUND_WINDOW_DAYS: '120', FEE_PER_THOUSAND: '14.5', ENVIRONMENT: 'staging', VERSION: 'v1.2.0', PAYMENTS_URL: 'http://payments.staging.svc:8080', DAYS: 'mon, tue, wed' }
  for (const [name, value] of Object.entries(plain)) assert.equal(shown(name, value), value, name)
})

test('a secret with a harmless name and a harmless form stays hidden: only what app.yaml calls a setting is shown', () => {
  const file = join(fresh('app-'), 'app.yaml'), environment = { BANK_PIN: '4711', ACCESS_CODE: 'K7Q2P9XA', PARTNER_UNLOCK: 'opensesame', HOOK_URL: 'https://hooks.example', REFUND_WINDOW_DAYS: '120', LEVEL: 'info', API_TOKEN: 't', LEDGER_URL: 'http://ledger.staging.svc:8080', B: '', PORT: 8080 }
  writeFileSync(file, `name: refunds
components:
  api:
    settings: {REFUND_WINDOW_DAYS: 120, API_TOKEN: t}
    secrets: [BANK_PIN, HOOK_URL]
  sender:
    environments:
      production:
        settings: {LEVEL: info}
    secrets:
      - ACCESS_CODE
`)
  const at = proc(environment), all = (lines: string[]) => Object.fromEntries(lines.filter(line => line.includes(' = ')).map(line => line.split(' = ')))
  assert.deepEqual(all(settings(at, file)), { ACCESS_CODE: '(hidden)', API_TOKEN: '(hidden)', B: '(empty)', BANK_PIN: '(hidden)', HOOK_URL: '(hidden)', LEDGER_URL: 'http://ledger.staging.svc:8080', LEVEL: 'info', PARTNER_UNLOCK: '(hidden)', PORT: '8080', REFUND_WINDOW_DAYS: '120' })
  for (const broken of ['', 'components: [', '- a list', 'name: refunds\n']) {
    writeFileSync(file, broken)
    const said = settings(at, file)
    assert.match(said[0], /can't be read, so nobody can tell a setting from a secret/, broken)
    assert.deepEqual([...new Set(Object.values(all(said)))].sort(), ['(empty)', '(hidden)'], broken)
  }
  assert.equal(mayShow(join(file, 'nowhere')), undefined)
  assert.match(settings(at)[0], /Every value is hidden/, 'without another word it reads the file in the image of the app: /app/app.yaml')
})

test('whom the app speaks to, by the names in its settings', async () => {
  // 10.43.0.9:5432 and 10.43.0.7:8080 as the kernel writes them, one caller at 8080, one socket that listens
  const at = proc({ DB_URL: 'postgresql://app:x@db:5432/app', PAYMENTS_URL: 'http://payments:8080', GONE_URL: 'http://nowhere:1' }, ['00000000:1F90 00000000:0000 0A', '0500000A:C001 09002B0A:1538 01', '0500000A:C002 09002B0A:1538 01', '0500000A:C003 07002B0A:1F90 02', '0500000A:1F90 0600000A:D001 01'])
  const find = async (host: string) => { if (host === 'nowhere') throw new Error('no such name'); return [host === 'db' ? '10.43.0.9' : '10.43.0.7'] }
  assert.deepEqual(await connections(at, find), ['listens at 8080', '1 calls at 8080: open', '2 to DB_URL:5432: open', '1 to PAYMENTS_URL:8080: waits for an answer'])
})

test('files are named, never read', () => {
  const at = proc({})
  writeFileSync(join(at, 'root/tmp/reports/day.csv'), 'Jane Smith, 12 High Street'); writeFileSync(join(at, 'root/tmp/3f9a1c77b2e84d10a5c6.tmp'), 'x'.repeat(5000))
  assert.deepEqual(files(at), ['2 files in /tmp, 0 MiB', '/tmp/(hidden)  5 KiB, 0 min old', '/tmp/reports/day.csv  1 KiB, 0 min old'])
})

test('the hour ends by itself: at the end in its own name, and never later than an hour', () => {
  const now = Date.parse('2026-12-25T14:12:00Z'), mounts = (name: string) => `1 2 0:5 / / rw\n8020 8000 259:2 /var/lib/kubelet/pods/6f/containers/${name}/0a1b /dev/termination-log rw - ext4\n`
  assert.equal(endOf(mounts(`look-${now / 1000 + 600}`), now), now + 600_000)
  assert.equal(endOf(mounts(`look-${now / 1000 + 999_999}`), now), now + 3_600_000)
  assert.equal(endOf(mounts('look-refunds'), now), now + 3_600_000)
  assert.ok(endOf(mounts(`look-${now / 1000 - 5}`), now) < now, 'an end that is over ends at once')
})

test('the whole tool beside a running program: it answers words, says what was asked, and never shows the secret', { timeout: 10_000 }, async t => {
  const child = spawn(process.execPath, ['-e', `require('http').createServer((q, a) => { a.statusCode = q.url === '/ready' ? 503 : 200; a.end() }).listen(0, '127.0.0.1', function () { console.log(this.address().port) })`], { env: { CARD_PROCESSOR_KEY: 'hunter2-hunter2', REFUND_WINDOW_DAYS: '120', PORT: '1' }, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => child.kill('SIGKILL'))
  const port = Number(await new Promise(done => child.stdout.once('data', d => done(String(d))))), at = `/proc/${child.pid}`
  const caller = connect(port, '127.0.0.1'); t.after(() => caller.destroy()); await new Promise(done => caller.once('connect', done))
  assert.ok((await connections(at)).some(line => line === `1 calls at ${port}: open` || line.endsWith(`calls at ${port}: open`)))
  assert.match(memory(at).join('\n'), /runs since 20\d\d-.*\nmemory of the program: \d+ MiB[^]*threads: \d+\nopen files and connections: \d+/)
  assert.deepEqual((await health(proc({ PORT: port }))).map(line => line.replace(/\d+ ms/, 'n ms')), ['/health says 200 after n ms', '/ready says 503 after n ms'])

  const file = join(fresh('app-'), 'app.yaml'); writeFileSync(file, 'components: {api: {settings: {REFUND_WINDOW_DAYS: 120}, secrets: [CARD_PROCESSOR_KEY]}}\n')
  const run = (words: string[], ...args: string[]) => new Promise<{ code: number | null, said: string }>(done => {
    const look = spawn(process.execPath, [program, ...args], { env: { LOOK_AT: at, LOOK_FILE: file }, stdio: ['pipe', 'pipe', 'inherit'] }); let said = ''
    t.after(() => look.kill('SIGKILL'))
    look.stdout.on('data', d => { said += d }); look.on('close', code => done({ code, said }))
    for (const word of words) look.stdin.write(`${word}\n`)
  })
  const { code, said } = await run(['settings', 'cat /etc/passwd', 'constructor', 'LINES', 'end'])
  assert.equal(code, 0)
  assert.match(said, /^A look inside, until 20.*It changes nothing/)
  assert.match(said, /asked for: settings\nCARD_PROCESSOR_KEY = \(hidden\)\nPORT = 1\nREFUND_WINDOW_DAYS = 120\n/)
  assert.match(said, /asked for: cat \/etc\/passwd\nThere is no word cat \/etc\/passwd/)
  assert.match(said, /There is no word constructor/)
  assert.match(said, /pave app logs[^]*This look is over\.\n$/)
  assert.ok(!said.includes('hunter2'))
  assert.deepEqual([(await run([], 'memory')).code, (await run([], 'shell')).code], [0, 3])
})
