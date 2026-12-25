// Every 30 seconds: did main of `org` move? Then bring the sign-in in step. Every ten minutes compare all, moved or not.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createLocalJWKSet, jwtVerify } from 'jose'
import { parse } from 'yaml'
import { account, Keycloak, reach } from './keycloak.ts'
import { headOf, untar, whatOrgSays } from './org.ts'
import { bringInStep } from './step.ts'

const env = (name: string, otherwise?: string) => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const org = env('ORG', 'pavedroads/org')
const seed = readFileSync(env('SEED_FILE'), 'utf8').trim()
const keycloak = new Keycloak(env('REALM', 'http://keycloak.sign-in.svc.cluster.local:8080/realms/pavedroads'), env('PASS_FILE', '/var/run/secrets/sign-in/token'), seed)
const state = { commit: '', looked: 0, compared: 0, problems: [] as string[] }
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))

async function get(url: string) {
  const answer = await reach(url, { headers: { 'user-agent': 'git/2.52' }, signal: AbortSignal.timeout(15_000) })
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`)
  return new Uint8Array(await answer.arrayBuffer())
}

const headNow = async () => headOf(Buffer.from(await get(`https://github.com/${org}.git/info/refs?service=git-upload-pack`)).toString('latin1'))
const saidAt = async (head: string) => whatOrgSays(untar(await get(`https://codeload.github.com/${org}/tar.gz/${head}`)), text => parse(text))

let running: Promise<unknown> = Promise.resolve()
const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
  const next = running.then(work, work)
  running = next.catch(() => {})
  return next
}

async function look() {
  const head = await headNow()
  state.looked = Date.now()
  if (head === state.commit && Date.now() - state.compared < 600_000) return
  const said = await saidAt(head)
  const agreedFile = env('AGREED_FILE', '/etc/people/agreed')
  const done = await bringInStep(said, keycloak, existsSync(agreedFile) ? readFileSync(agreedFile, 'utf8').trim() : '')
  for (const line of said.problems) say('warn', line)
  for (const line of done) say(line.startsWith('HELD') ? 'error' : 'info', line)
  Object.assign(state, { commit: head, compared: Date.now(), problems: [...said.problems, ...done.filter(d => d.startsWith('HELD'))] })
}

async function order(name: string, out: boolean, by: string) {
  const who = (await keycloak.everybody()).get(name)
  if (!who) throw new Error(`${name} has no account here`)
  if (out) await keycloak.out(who, `${new Date().toISOString()} by ${by}`)
  else { await keycloak.letBackIn(who); state.compared = 0 }
  say('warn', `${name} was ${out ? 'put out' : 'let back in'} by ${by}`)
}

// By hand, inside the pod: node main.ts out owen-price amara-mensah
const [word, name, by] = process.argv.slice(2)
if (word === 'out' || word === 'in') {
  await order(name, word === 'out', by)
  process.exit(0)
}

// The second way of the sign-in: writes the whole folder that Keycloak reads at its start, with everybody in it. node main.ts files FROM TO
if (word === 'files') {
  const from = name, to = by, people = [...(await saidAt(await headNow())).people.values()]
  const realm = JSON.parse(readFileSync(join(from, 'pavedroads-realm.json'), 'utf8'))
  realm.groups = [...new Set(people.flatMap(p => p.groups))].sort().map(group => ({ name: group }))
  writeFileSync(join(to, 'pavedroads-realm.json'), JSON.stringify(realm))
  copyFileSync(join(from, 'pavedroads-users-0.json'), join(to, 'pavedroads-users-0.json'))
  writeFileSync(join(to, 'pavedroads-users-1.json'), JSON.stringify({ realm: 'pavedroads', users: people.map(p => account(p, seed)) }))
  say('info', `${people.length} people are written down for Keycloak`)
  process.exit(0)
}

// Pave only carries the order. It counts when pave-approval signed it.
// Its public key is read for each order, so a new one counts without a restart.
const signersFile = env('SIGNERS_FILE', '/etc/people/approval.jwks.json')
const used = new Map<string, number>()
createServer(async (request, response) => {
  const end = (code: number, body: unknown) => response.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (request.url === '/health') return end(200, {})
  if (request.url === '/ready') return end(Date.now() - state.looked < 600_000 ? 200 : 503, state)
  const asked = /^\/v1\/proved\/([1-9][0-9]{0,18})$/.exec(request.url ?? '')
  if (request.method === 'GET' && asked) return keycloak.proved(asked[1]).then(proved => end(200, { proved }), error => { say('error', String(error)); end(503, {}) })
  if (request.method !== 'POST' || request.url !== '/v1/orders' || !existsSync(signersFile)) return end(404, {})
  try {
    const signers = createLocalJWKSet(JSON.parse(readFileSync(signersFile, 'utf8')))
    let paper = ''
    for await (const part of request) if ((paper += part).length > 10_000) return end(413, {})
    const { payload } = await jwtVerify(paper, signers, { issuer: 'pave-approval', audience: 'people', typ: 'order+jwt', algorithms: ['EdDSA'], maxTokenAge: '5 minutes', requiredClaims: ['jti', 'exp'] })
    for (const [id, until] of used) if (until < Date.now()) used.delete(id)
    if (used.has(payload.jti!)) return end(409, { error: 'this order was carried out already' })
    if (payload.order !== 'out' && payload.order !== 'in') return end(400, { error: 'an order is out or in' })
    used.set(payload.jti!, Date.now() + 600_000)
    await oneAtATime(() => order(String(payload.name), payload.order === 'out', String(payload.by)))
    end(200, {})
  } catch (error) { say('error', String(error)); end(403, { error: 'refused' }) }
}).listen(Number(env('PORT', '8080')))

let trouble = ''
for (;;) {
  const now = await oneAtATime(look).then(() => '', error => (error as Error).message)
  if (now !== trouble) say(now ? 'error' : 'info', now || 'it works again')          // once, not every half minute
  trouble = now
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '30000'))))
}
