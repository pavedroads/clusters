// The door itself, HAProxy with our file, in a container. Behind it stands nobody, so whoever gets through reads 503.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { after, test } from 'node:test'
import { text } from './files.ts'

const [tag, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('docker.io/library/haproxy:'))!.split(/\s+/)
const image = `${tag}@${digest}`
const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' })
const skip = docker('version').status !== 0 && 'Docker is not on this computer'
const allowed = Number(/^CALLS_A_MINUTE=(\d+)/m.exec(text('settings.env'))![1]), box = `clusters-door-${process.pid}`, quick = `${box}-quick`
const password = randomBytes(12).toString('hex'), sealed = spawnSync('openssl', ['passwd', '-5', '-stdin'], { input: password, encoding: 'utf8' }).stdout.trim()
let address = ''
const atTheEnd: (() => void)[] = []
after(() => { for (const work of atTheEnd) work() })

/** One caller from outside: how often each answer came, and the last sentence. */
const once = (page: string) => new Promise<{ status: number, says: string, after?: string | undefined }>((done, failed) => http.get(address, { headers: { host: `${page}.pavedroads.localhost:7080` } }, async answer => {
  let says = ''
  for await (const part of answer) says += part
  done({ status: answer.statusCode!, says, after: answer.headers['retry-after'] })
}).on('error', failed))
async function calls(page: string, times: number) {
  const seen: Record<number, number> = {}
  let last = await once(page)
  for (let n = 1; n <= times; n++) { seen[last.status] = (seen[last.status] ?? 0) + 1; if (n < times) last = await once(page) }
  return { ...last, seen }
}
/** Another caller, from another address: the container itself. */
const neighbour = (page: string) => /HTTP\/1\.\d (\d+)/.exec(docker('exec', box, 'wget', '-S', '-O', '-', '--header', `Host: ${page}.pavedroads.localhost:7080`, 'http://127.0.0.1:7080/').stderr)?.[1]

/** Starts the door. For it a minute may be shorter, so that a test need not wait. */
async function start(name: string, minute: string, ...network: string[]): Promise<string> {
  const folder = mkdtempSync(`${tmpdir()}/door-`), file = text('door/haproxy.cfg'), clock = file.replace('gpc0_rate(1m)', `gpc0_rate(${minute})`)
  assert.ok(minute === '1m' || clock !== file, 'the limit counts by the minute')
  atTheEnd.push(() => { docker('rm', '-f', name); rmSync(folder, { recursive: true, force: true }) })
  writeFileSync(`${folder}/haproxy.cfg`, clock); writeFileSync(`${folder}/away.html`, text('door/away.html')); chmodSync(folder, 0o755)
  const { status, stderr } = docker('run', '-d', '--rm', '--name', name, ...network, '--memory', '96m', '-p', '127.0.0.1::7080', '-e', `CALLS_A_MINUTE=${allowed}`, '-e', `SENDER_NONPROD=${sealed}`, '-e', `SENDER_PRODUCTION=${sealed}`, '-v', `${folder}:/usr/local/etc/haproxy:ro`, image)
  assert.equal(status, 0, stderr)
  address = `http://${docker('port', name, '7080').stdout.trim().split('\n')[0]}/`
  for (let n = 0; n < 50; n++) { if (await once('nobody').then(() => true, () => false)) return address; await new Promise(done => setTimeout(done, 100)) }
  assert.fail(docker('logs', name).stderr)
}

test('a flood from one address stops at the door with a sentence, and everybody else goes on', { skip }, async () => {
  await start(box, '1m')
  assert.deepEqual((await calls('merchant-app.production', allowed)).seen, { 503: allowed }, 'as many as allowed get through')
  const more = await calls('merchant-app.production', 3)
  assert.deepEqual(more.seen, { 429: 3 })
  assert.match(more.says, new RegExp(`^Too many calls: more than ${allowed} in a minute`))
  assert.equal(more.after, '60')
  assert.deepEqual((await calls('payments.production', 1)).seen, { 503: 1 }, 'the next app goes on, also for this address')
  assert.equal(neighbour('merchant-app.production'), '503', 'another address goes on')
  await new Promise(done => setTimeout(done, 2_500))
  assert.deepEqual((await calls('merchant-app.production', 1)).seen, { 429: 1 }, 'a few seconds are not enough')
})

test('whoever was stopped still reaches the sign-in, the portal, and the pages for our own people', { skip }, async () => {
  for (const page of ['login', 'portal', 'api', 'desk-payouts.staff.production']) assert.deepEqual((await calls(page, 1)).seen, { 503: 1 }, page)
})

test('whoever waits a minute goes on, however big the flood was', { skip }, async () => {
  await start(quick, '3s')       // twenty times quicker than in the cluster
  const flood = await calls('merchant-app.production', allowed * 5)
  assert.ok(flood.seen[429]! > 0, JSON.stringify(flood.seen))
  await new Promise(done => setTimeout(done, 3_100))
  assert.deepEqual((await calls('merchant-app.production', 1)).seen, { 503: 1 })
})

test('only a cluster with its password hands in figures and traces, and everybody may read which alarms ring', { skip }, async () => {
  await start(`${box}-write`, '1m')
  const ask = (name: string, path: string, pass?: string) => new Promise<number>((done, failed) => http.request(address + path, { method: 'POST', headers: { host: `${name}.pavedroads.localhost:7080`, ...(pass ? { authorization: `Basic ${Buffer.from(pass).toString('base64')}` } : {}) } }, answer => { answer.resume(); done(answer.statusCode!) }).on('error', failed).end())
  for (const [name, path] of [['metrics', 'api/v1/write'], ['metrics', 'api/v1/write/'], ['metrics', 'api/v1/%77rite'], ['metrics', '/api/v1/write'], ['metrics', 'api/v1/alerts/../write'], ['traces', 'v1/traces'], ['traces', 'opentelemetry.proto.collector.trace.v1.TraceService/Export'], ['TRACES', '']] as const) {
    assert.equal(await ask(name, path), 401, `${name} ${path} without a pass`)
    assert.equal(await ask(name, path, 'production:guessed'), 401, `${name} ${path} with a wrong pass`)
    assert.equal(await ask(name, path, `production:${password}`), 503, `${name} ${path} with the right one: through, and nobody stands behind the door`)
  }
  assert.equal(await ask('metrics', 'api/v1/alerts'), 503, 'reading needs no pass')
})

test('what stands behind the first word of an address is a secret: the door writes down that somebody came, and not the key in their link', { skip }, async () => {
  const name = `${box}-lines`, key = randomBytes(20).toString('hex'), code = randomBytes(20).toString('hex')
  await start(name, '1m')
  for (const path of [`key/${key}`, `realms/pavedroads/callback?code=${code}`, `key%2F${key}`, `?code=${code}`]) await new Promise<void>((done, failed) => http.get(address + path, { headers: { host: 'merchant-app.production.pavedroads.localhost:7080' } }, answer => { answer.resume(); done() }).on('error', failed))
  await new Promise(done => setTimeout(done, 300))
  const { stdout, stderr } = docker('logs', name), lines = stdout + stderr
  assert.match(lines, /merchant-app\.production\.pavedroads\.localhost production\/\S+ \S+ 503 .* GET \/key\n/, lines)
  assert.match(lines, /GET \/realms\n/)
  assert.ok(!lines.includes(key) && !lines.includes(code), lines)
})

const PERSON = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', looksAgain = '<meta http-equiv="refresh" content="10">'
const opens = (page: string, accept: string) => new Promise<{ status: number, type: string, says: string }>((done, failed) => http.get(address, { headers: { host: `${page}.pavedroads.localhost:7080`, accept } }, async answer => {
  let says = ''
  for await (const part of answer) says += part
  done({ status: answer.statusCode!, type: answer.headers['content-type'] ?? '', says })
}).on('error', failed))

test('the portal is away: a person reads what that means and need not press anything, and a program gets its number', { skip }, async () => {
  await start(`${box}-away`, '1m')
  for (const page of ['portal', 'login']) {
    const { status, type, says } = await opens(page, PERSON)
    assert.deepEqual([status, type], [503, 'text/html; charset=utf-8'], page)
    assert.match(says, /This part is starting, or somebody has stopped it for a while\. No app needs it/)
    assert.ok(says.includes(looksAgain))
  }
  assert.equal((await opens('api', 'application/json')).status, 503)
  assert.doesNotMatch((await opens('merchant-app.production', PERSON)).says, /No app needs it/, 'an app itself is away: then this would not be true')
})

test('the gateway stands already and the portal does not: a person reads the same page, and a program the words of the gateway', { skip }, async () => {
  const net = `${box}-net`, gateway = `${box}-gateway`, folder = mkdtempSync(`${tmpdir()}/gateway-`)
  atTheEnd.push(() => { docker('rm', '-f', gateway, `${box}-starting`); docker('network', 'rm', net); rmSync(folder, { recursive: true, force: true }) })
  writeFileSync(`${folder}/haproxy.cfg`, 'defaults\n  mode http\n  timeout client 9s\n  timeout server 9s\n  timeout connect 9s\nfrontend gateway\n  bind :30080\n  http-request return status 503 content-type text/plain string "no healthy upstream"\n'); chmodSync(folder, 0o755)
  assert.equal(docker('network', 'create', net).status, 0)
  assert.equal(docker('run', '-d', '--rm', '--name', gateway, '--network', net, '--network-alias', 'k3d-platform-server-0', '-v', `${folder}:/usr/local/etc/haproxy:ro`, image).status, 0)
  await start(`${box}-starting`, '1m', '--network', net)
  let program = await opens('api', 'application/json')
  for (let n = 0; n < 50 && !program.says.includes('upstream'); n++) { await new Promise(done => setTimeout(done, 200)); program = await opens('api', 'application/json') }
  assert.deepEqual([program.status, program.type, program.says], [503, 'text/plain', 'no healthy upstream'])
  const person = await opens('portal', PERSON)
  assert.equal(person.status, 503)
  assert.ok(person.says.includes('No app needs it') && person.says.includes(looksAgain), person.says)
})

test('the outer door: a whole machine is off, and the page says how long a start takes', { skip }, () => {
  const name = `${box}-outer`, folder = mkdtempSync(`${tmpdir()}/outer-`)
  atTheEnd.push(() => { docker('rm', '-f', name); rmSync(folder, { recursive: true, force: true }) })
  for (const [file, from] of [['haproxy.cfg', 'machine/door.cfg'], ['away.html', 'machine/away.html']] as const) writeFileSync(`${folder}/${file}`, text(from))
  chmodSync(folder, 0o755)
  assert.ok(text('machine/Dockerfile').includes('COPY away.html /etc/haproxy/'), 'the page is in the image')
  assert.equal(docker('run', '-d', '--rm', '--name', name, '--network', 'none', '-v', `${folder}:/etc/haproxy:ro`, image, 'haproxy', '-db', '-f', '/etc/haproxy/haproxy.cfg').status, 0)
  const ask = (host: string) => docker('exec', name, 'sh', '-c', `for i in 1 2 3 4 5 6 7 8 9; do printf 'GET / HTTP/1.0\\r\\nHost: ${host}.pavedroads.localhost:7080\\r\\n\\r\\n' | nc 127.0.0.1 7080 && exit; sleep 0.3; done`).stdout
  for (const host of ['portal', 'approve']) {
    const said = ask(host)
    assert.match(said, /^HTTP\/1\.\d 503 /, said)
    assert.ok(said.includes('The machine behind this page is starting, or it is off') && said.includes(looksAgain), said)
  }
})
