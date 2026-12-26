// Every 30 seconds: did main of `company-org` move? Then bring the sign-in in step. Every ten minutes compare all, moved or not.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createLocalJWKSet, jwtVerify } from 'jose'
import { parse } from 'yaml'
import { account, Keycloak, reach } from './keycloak.ts'
import { headOf, untar, whatOrgSays } from './org.ts'
import { bringInStep } from './step.ts'

const env = (name: string, otherwise?: string) => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const org = env('ORG', 'pavedroads/company-org')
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
  await writeDown()
  Object.assign(state, { commit: head, compared: Date.now(), problems: [...said.problems, ...done.filter(d => d.startsWith('HELD'))] })
}

/** Who is out stands beside the database too, in the list `people-out`: the second way of the sign-in has no database, and without this list everybody would come back in. */
async function writeDown() {
  const list = env('OUT_LIST', '')
  if (!list) return
  const out = [...(await keycloak.everybody()).values()].filter(u => u.putOut).map(u => `${u.name}: ${JSON.stringify(u.putOut)}\n`).sort().join('')
  const answer = await reach(list, {
    method: 'PATCH', signal: AbortSignal.timeout(10_000), body: JSON.stringify({ data: { out } }),
    headers: { authorization: `Bearer ${readFileSync(env('CLUSTER_PASS_FILE', '/var/run/secrets/cluster/token'), 'utf8').trim()}`, 'content-type': 'application/merge-patch+json' },
  })
  if (!answer.ok) throw new Error(`the list of those who are out was not written: Kubernetes answers ${answer.status}`)
}

class Nobody extends Error {}

async function order(name: string, out: boolean, by: string) {
  const who = (await keycloak.everybody()).get(name)
  if (!who) throw new Nobody(`${name} has no account here`)
  if (out) await keycloak.out(who, `${new Date().toISOString()} by ${by}`)
  else {
    // Whoever is not out stays as they are: letting them in again would sign them out for a moment.
    if (who.putOut) { await keycloak.letBackIn(who); state.compared = 0 }
    // Their line opens the door, and it is read at once. Before that nobody says that they are in.
    if (!state.compared) await look()
    if (!who.putOut) return say('info', `${by} lets ${name} in, and nothing keeps them out here`)
  }
  say('warn', `${name} was ${out ? 'put out' : 'let back in'} by ${by}`)
  await writeDown().catch(error => { say('error', error.message); state.compared = 0 })      // the order counts already. The next look writes the list
}

// By hand, inside the pod: node main.ts out owen-price amara-mensah
const [word, name, by] = process.argv.slice(2)
if (word === 'out' || word === 'in') {
  await order(name, word === 'out', by)
  process.exit(0)
}

// The second way of the sign-in: writes the whole folder that Keycloak reads at its start, with everybody in it. node main.ts files FROM TO
// Without the list of those who are out it writes nothing, so Keycloak does not start and nobody comes in.
if (word === 'files') {
  const list = env('OUT_FILE', '/etc/people-out/out')
  let out: { [name: string]: string }
  try {
    out = parse(readFileSync(list, 'utf8')) ?? {}
    if (typeof out !== 'object' || Array.isArray(out)) throw new Error('it is no list of names, such as "owen-price: put out by hand"')
  } catch (error) {
    say('error', `Nobody can tell whom Security put out, so nobody comes in. ${list}: ${(error as Error).message}. Is nobody out? Then write an empty list: kubectl --context k3d-platform -n sign-in patch configmap people-out --type merge -p '{"data":{"out":""}}'`)
    process.exit(1)
  }
  const from = name, to = by, people = [...(await saidAt(await headNow())).people.values()]
  const realm = JSON.parse(readFileSync(join(from, 'pavedroads-realm.json'), 'utf8'))
  realm.groups = [...new Set(people.flatMap(p => p.groups))].sort().map(group => ({ name: group }))
  writeFileSync(join(to, 'pavedroads-realm.json'), JSON.stringify(realm))
  copyFileSync(join(from, 'pavedroads-users-0.json'), join(to, 'pavedroads-users-0.json'))
  writeFileSync(join(to, 'pavedroads-users-1.json'), JSON.stringify({ realm: 'pavedroads', users: people.map(p => account(p, seed, out[p.name] === undefined ? undefined : String(out[p.name]))) }))
  say('info', `${people.length} people are written down for Keycloak, and ${people.filter(p => out[p.name] !== undefined).length} of them stand on the list of those who are out`)
  process.exit(0)
}

// Pave only carries the order. It counts when pave-approval signed it.
// Its public key is read for each order, so a new one counts without a restart.
const signersFile = env('SIGNERS_FILE', '/etc/people/approval.jwks.json')
/** Each paper by its number, until its time is over. Pave brings one again when it heard no answer, also while we still work on it. It counts once, and both hear how it went. */
const taken = new Map<string, { work: Promise<void>, until: number }>()
createServer(async (request, response) => {
  const end = (code: number, body: unknown) => response.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (request.url === '/health') return end(200, {})
  if (request.url === '/ready') return end(Date.now() - state.looked < 600_000 ? 200 : 503, state)
  const asked = /^\/v1\/proved\/([1-9][0-9]{0,18})$/.exec(request.url ?? '')
  if (request.method === 'GET' && asked) return keycloak.proved(asked[1]).then(proved => end(200, { proved }), error => { say('error', String(error)); end(503, {}) })
  if (request.method !== 'POST' || request.url !== '/v1/orders' || !existsSync(signersFile)) return end(404, {})
  let paper = ''
  for await (const part of request) if ((paper += part).length > 10_000) return end(413, {})
  let said: { [name: string]: unknown }
  try {
    const signers = createLocalJWKSet(JSON.parse(readFileSync(signersFile, 'utf8')))
    // How long a paper counts is written in it by whoever signs it (`security-guardrails/approval/calls.ts`), and nowhere here.
    said = (await jwtVerify(paper, signers, { issuer: 'pave-approval', audience: 'people', typ: 'order+jwt', algorithms: ['EdDSA'], requiredClaims: ['jti', 'exp'] })).payload
  } catch (error) { say('error', String(error)); return end(403, { error: 'refused' }) }
  if (said.order !== 'out' && said.order !== 'in') return end(400, { error: 'an order is out or in' })
  for (const [old, { until }] of taken) if (until < Date.now()) taken.delete(old)
  const id = String(said.jti), had = taken.get(id), work = had?.work ?? oneAtATime(() => order(String(said.name), said.order === 'out', String(said.by)))
  if (!had) taken.set(id, { work, until: Number(said.exp) * 1000 + 60_000 })
  try {
    await work
    if (had) return end(409, { error: 'this order was carried out already' })
    end(200, {})
  } catch (error) {
    if (error instanceof Nobody) { say('error', error.message); return end(404, { error: error.message }) }
    if (taken.get(id)?.work === work) taken.delete(id)      // the paper is good and the sign-in is not there: the same paper counts when Pave brings it once more
    if (!had) say('error', `${said.name} is not ${said.order} yet: ${(error as Error).message}`)
    end(503, { error: 'the sign-in does not answer, bring this order again' })
  }
}).listen(Number(env('PORT', '8080')))

let trouble = ''
for (;;) {
  const now = await oneAtATime(look).then(() => '', error => (error as Error).message)
  if (now !== trouble) say(now ? 'error' : 'info', now || 'it works again')          // once, not every half minute
  if (now) state.problems = [now]      // /ready says it too
  trouble = now
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '30000'))))
}
