// The door itself, HAProxy with our file, in a container. Behind it stands nobody, so whoever gets through reads 503.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import http from 'node:http'
import { after, before, test } from 'node:test'
import { root, text } from './files.ts'

const [name, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('docker.io/library/haproxy:'))!.split(/\s+/)
const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' })
const skip = docker('version').status !== 0 && 'Docker is not on this computer'
const allowed = Number(/^CALLS_A_MINUTE=(\d+)/m.exec(text('settings.env'))![1]), box = `clusters-door-${process.pid}`
let address = ''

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

before(async () => {
  if (skip) return
  const { status, stderr } = docker('run', '-d', '--rm', '--name', box, '--memory', '96m', '-p', '127.0.0.1::7080', '-e', `CALLS_A_MINUTE=${allowed}`, '-v', `${root}door:/usr/local/etc/haproxy:ro`, `${name}@${digest}`)
  assert.equal(status, 0, stderr)
  address = `http://${docker('port', box, '7080').stdout.trim().split('\n')[0]}/`
  for (let n = 0; n < 50; n++) { if (await once('nobody').then(() => true, () => false)) return; await new Promise(done => setTimeout(done, 100)) }
  assert.fail(docker('logs', box).stderr)
})
after(() => { if (!skip) docker('rm', '-f', box) })

test('a flood from one address stops at the door with a sentence, and everybody else goes on', { skip }, async () => {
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
