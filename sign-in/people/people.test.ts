import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Keycloak } from './keycloak.ts'
import { headOf, onCall, onlyANumber, tooMany, untar, whatOrgSays } from './org.ts'
import { codeAt, standIn } from './stand-in.ts'
import { bringInStep } from './step.ts'

/** A folder of its own. It is gone when the tests end. */
const made: string[] = [], fresh = (name: string) => { made.push(mkdtempSync(join(tmpdir(), name))); return made.at(-1)! }
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

// JSON is YAML too, so these tests need no package.
const read = (text: string) => JSON.parse(text)
const team = (name: string, members: object, more = {}) => [`teams/${name}.yaml`, JSON.stringify({ name, members, invented: true, ...more })] as const
const org = (accounts: object, ...teams: (readonly [string, string])[]) => new Map<string, string>([['accounts.yaml', JSON.stringify(accounts)], ...teams])
const checkout = team('checkout', { 'sofia-marques': 'approver', 'yuki-tanaka': 'approver', 'leila-haddad': { role: 'engineer', playedBy: 'A-Real-Account' }, 'owen-price': 'engineer', 'ben-whitfield': 'product' })
const security = team('security', { 'amara-mensah': 'security', 'daniel-cho': 'security' })

test('the codes are those of RFC 6238', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  assert.equal(codeAt(secret, 59), '287082')
  assert.equal(codeAt(secret, 1111111109), '081804')
  assert.equal(codeAt(secret, 2000000000), '279037')
  assert.match(standIn('seed', 'leila-haddad').secret, /^[A-Z2-7]{32}$/)
  assert.notEqual(standIn('seed', 'leila-haddad').password, standIn('seed', 'owen-price').password)
})

test('the answer of Git and a packed folder', () => {
  const sha = 'a'.repeat(40)
  assert.equal(headOf(`001e# service=git-upload-pack\n00000153${sha} HEAD\0multi_ack\n003d${sha} refs/heads/main\n0000`), sha)
  assert.throws(() => headOf('nothing'))
  const folder = fresh('org-')
  mkdirSync(join(folder, 'company-org-abc/teams'), { recursive: true })
  writeFileSync(join(folder, 'company-org-abc/teams/checkout.yaml'), 'name: checkout\n# é\n')
  writeFileSync(join(folder, 'company-org-abc/empty.yaml'), '')
  const packed = execFileSync('tar', ['-czf', '-', '--format=pax', '-C', folder, 'company-org-abc'], { maxBuffer: 1e7 })
  const files = untar(packed)
  assert.equal(files.get('teams/checkout.yaml'), 'name: checkout\n# é\n')
  assert.equal(files.get('empty.yaml'), '')
})

test('Leila is an engineer in checkout, and a real account plays them', () => {
  const said = whatOrgSays(org({ 'a-real-account': 4711 }, checkout, security), read)
  assert.deepEqual(said.people.get('leila-haddad')!.groups, ['checkout', 'checkout-engineer', 'everyone', 'me-leila-haddad'])
  const real = said.people.get('a-real-account')!
  assert.equal(real.number, '4711')
  assert.deepEqual(real.groups, ['checkout', 'checkout-engineer', 'everyone', 'me-a-real-account'])
  assert.deepEqual(real.plays, ['checkout/leila-haddad'])
  assert.equal(said.people.size, 8)
})

test('a real account without a number does not get in', () => {
  const said = whatOrgSays(org({}, checkout), read)
  assert.equal(said.people.has('a-real-account'), false)
  assert.match(said.problems.join(), /no number/)
})

test('nobody gets in with playedBy in a real team, a strange role or the number of somebody else', () => {
  const real = team('real', { 'b-real-account': { role: 'engineer', playedBy: 'a-real-account' }, 'c-real-account': 'admin' }, { invented: false })
  const said = whatOrgSays(org({ 'a-real-account': 1, 'b-real-account': 2, 'c-real-account': 3 }, real), read)
  const groups = (name: string) => said.people.get(name)!.groups
  assert.deepEqual([...said.people.keys()].map(groups), [['everyone', 'me-b-real-account', 'real', 'real-engineer'], ['everyone', 'me-a-real-account'], ['everyone', 'me-c-real-account']], 'a number alone opens no team')
  assert.throws(() => whatOrgSays(org({ x1: 5, x2: 5 }, real), read), /one number/)
  assert.throws(() => whatOrgSays(new Map([checkout]), read), /accounts.yaml/)
})

test('Owen joins Checkout: a number without a team comes in, to ask for one', () => {
  const said = whatOrgSays(org({ 'a-real-account': 4711, 'a-second-account': { number: 87654321, person: 'A-Real-Account' } }, team('checkout', { 'owen-price': 'engineer' })), read)
  assert.deepEqual(said.people.get('a-real-account'), { name: 'a-real-account', invented: false, number: '4711', person: 'a-real-account', plays: [], groups: ['everyone', 'me-a-real-account'], away: false })
  assert.equal(said.people.get('a-second-account')!.person, 'a-real-account', 'two accounts, one person')
  assert.deepEqual([...said.people.values()].filter(onlyANumber).map(p => p.name), ['a-real-account', 'a-second-account'])
})

test('an owner is a real person of Platform and Security while these teams are invented', () => {
  const strong = ['strong-accounts.yaml', JSON.stringify({ github: { platform: 'a-real-account', security: 'no second person' }, 'clusters-machine': { platform: 'b-real-account', security: 'c-real-account' } })] as const
  const teams = (invented: boolean) => [team('platform', { 'chloe-dubois': 'platform' }, { invented }), team('security', { 'amara-mensah': 'security', 'daniel-cho': 'security' })]
  const accounts = { 'a-real-account': 1, 'b-real-account': 2, 'chloe-dubois': 3 }
  const said = whatOrgSays(org(accounts, ...teams(true), strong), read)
  assert.deepEqual(said.people.get('a-real-account')!.groups, ['everyone', 'me-a-real-account', 'platform', 'platform-platform', 'security', 'security-security'])
  assert.deepEqual(said.people.get('b-real-account')!.groups, ['everyone', 'me-b-real-account'], 'another strong door makes nobody one of Security')
  assert.deepEqual(said.problems.filter(p => p.startsWith('strong')), ['strong-accounts.yaml: c-real-account has the door clusters-machine, but no number in accounts.yaml'])
  assert.deepEqual(whatOrgSays(org(accounts, ...teams(false), strong), read).people.get('a-real-account')!.groups, ['everyone', 'me-a-real-account', 'security', 'security-security'], 'Platform has real people now')
})

test('A guest has a last day: reads until then, belongs to no team, and 45 days are too long', () => {
  const at = (day: string, until: unknown, more = {}) => whatOrgSays(org({ 'an-auditor': 4712, ...more }, checkout, ['guests.yaml', JSON.stringify({ 'An-Auditor': { reason: 'yearly audit', until } })]), read, new Date(`${day}T12:00:00Z`))
  const guest = at('2026-12-25', '2027-01-20').people.get('an-auditor')!
  assert.deepEqual([guest.groups, guest.guest], [['guests', 'me-an-auditor'], '2027-01-20'])
  assert.ok(at('2027-01-20', '2027-01-20').people.has('an-auditor'), 'the last day counts')
  assert.equal(at('2027-01-21', '2027-01-20').people.has('an-auditor'), false)
  for (const wrong of ['2027-02-08', undefined, 'soon']) assert.match(at('2026-12-25', wrong).problems.join(), /an-auditor needs a last day, at most 30 days away/)
  assert.equal(at('2026-12-25', '2027-02-08').people.has('an-auditor'), false)
  assert.match(at('2026-12-25', '2027-01-20', { 'an-auditor': undefined }).problems.join(), /an-auditor has no number/)
})

test('away closes the door until the day', () => {
  const t = team('merchants', { 'ines-carvalho': { role: 'approver', away: '2027-09-01' } })
  assert.equal(whatOrgSays(org({}, t), read, new Date('2027-08-31T12:00:00Z')).people.get('ines-carvalho')!.away, true)
  assert.equal(whatOrgSays(org({}, t), read, new Date('2027-09-01T00:00:00Z')).people.get('ines-carvalho')!.away, false)
})

test('a list with a mistake is named, so that somebody can mend it', () => {
  for (const name of ['rota.yaml', 'guests.yaml', 'strong-accounts.yaml', 'accounts.yaml'])
    assert.throws(() => whatOrgSays(org({ 'a-real-account': 4711 }, checkout, [name, '2026-12-21: {first: yuki-tanaka']), read), new RegExp(`^Error: ${name} in company-org can't be read, so nobody's account changes until it can: `), name)
})

test('the rota', () => {
  const rota = JSON.stringify({ '2026-12-21': { first: 'Yuki-Tanaka', second: 'leila-haddad' }, '2026-12-28': 'leila-haddad' })
  assert.equal(onCall(rota, read, new Date('2026-12-25T00:00:00Z')), 'yuki-tanaka')
  assert.equal(onCall(rota, read, new Date('2027-01-05T00:00:00Z')), 'leila-haddad')
  assert.equal(onCall(undefined, read, new Date()), undefined)
})

test('three at once, half of a team or an empty list is held', () => {
  const g = (t: string) => ['everyone', t, `${t}-engineer`]
  const five = new Map(['a', 'b', 'c', 'd', 'e'].map(n => [n, g('checkout')]))
  const without = (...names: string[]) => new Map([...five].filter(([n]) => !names.includes(n)))
  assert.deepEqual(tooMany(five, without('a')), [])
  assert.deepEqual(tooMany(five, without('a', 'b')), [])
  assert.deepEqual(tooMany(five, without('a', 'b', 'c')), ['a', 'b', 'c'])
  assert.deepEqual(tooMany(new Map([['a', g('two')], ['b', g('two')]]), new Map()), ['a', 'b'])
  assert.deepEqual(tooMany(new Map([['a', g('platform')]]), new Map([['a', g('platform')]])), [])
  const alone = new Map(['a', 'b', 'c'].map(n => [n, ['everyone', `me-${n}`]]))
  assert.deepEqual(tooMany(alone, new Map([['a', alone.get('a')!]])), ['b', 'c'], 'also those without a team')
  assert.deepEqual(tooMany(alone, new Map(['a', 'b', 'c'].map(n => [n, g('checkout')]))), [], 'whoever gets a team does not go')
})

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  const { port } = server.address() as any
  await new Promise(done => server.close(done))
  return port
}

// A small stand-in for Keycloak: just what keycloak.ts asks for.
async function fake(t: any) {
  const users = new Map<string, any>(), groups = new Map<string, string>(), log: string[] = [], list = { out: undefined as string | undefined }, away = { now: false, after: 0 }
  let n = 0
  const server = createServer(async (q, a) => {
    let body = ''
    for await (const part of q) body += part
    const url = new URL(q.url!, 'http://x'), end = (code: number, said?: unknown) => a.writeHead(code).end(said === undefined ? '' : JSON.stringify(said))
    if (away.after) await new Promise(done => setTimeout(done, away.after))
    if (away.now) return end(503)
    if (url.pathname.endsWith('/token')) {
      assert.equal(new URLSearchParams(body).get('client_assertion'), 'the pod pass')
      return end(200, { access_token: 'x', expires_in: 600 })
    }
    const path = url.pathname.replace('/admin/realms/pavedroads', ''), said = body ? JSON.parse(body) : undefined
    if (path === '/the-list') { assert.deepEqual([q.method, q.headers.authorization, q.headers['content-type']], ['PATCH', 'Bearer the pod pass', 'application/merge-patch+json']); list.out = said.data.out; return end(200, {}) }
    if (q.method !== 'GET') log.push(`${q.method} ${path.replace(/u\d+/, id => users.get(id)?.username ?? id)}`)
    if (path === '/groups') {
      if (q.method === 'POST') { groups.set(said.name, `g${++n}`); return end(201) }
      return end(200, [...groups].map(([name, id]) => ({ name, id })))
    }
    if (path === '/users') {
      if (q.method === 'GET') return end(200, [...users.values()].slice(Number(url.searchParams.get('first')), Number(url.searchParams.get('first')) + 100))
      const id = `u${++n}`
      for (const g of said.groups) assert.ok(groups.has(g.slice(1)), g)
      users.set(id, { ...said, id, groups: said.groups.map((g: string) => g.slice(1)), credentials: said.credentials.map((c: any, i: number) => ({ ...c, id: `c${i}` })) })
      return end(201)
    }
    if (path === '/events') return end(200, [{ error: 'access_denied', details: { identity_provider: 'github', identity_provider_identity: '815' } }, { error: 'user_disabled', details: { identity_provider: 'github', identity_provider_identity: '816' } }])
    const [, , id, what, which] = path.split('/'), u = users.get(id)
    if (!u) return end(404)
    if (!what && q.method === 'DELETE') { users.delete(id); return end(204) }
    if (!what) { Object.assign(u, said); return end(204) }
    if (what === 'groups' && q.method === 'GET') return end(200, u.groups.map((name: string) => ({ name, id: groups.get(name) })))
    if (what === 'groups') {
      const name = [...groups].find(([, g]) => g === which)![0]
      u.groups = q.method === 'PUT' ? [...u.groups, name] : u.groups.filter((g: string) => g !== name)
      return end(204)
    }
    if (what === 'federated-identity' && q.method === 'GET') return end(200, u.federatedIdentities)
    if (what === 'federated-identity') { u.federatedIdentities = q.method === 'POST' ? [said] : []; return end(204) }
    if (what === 'credentials' && q.method === 'GET') return end(200, u.credentials)
    if (what === 'credentials') { u.credentials = u.credentials.filter((c: any) => c.id !== which); return end(204) }
    if (what === 'logout') return end(204)
    end(500)
  }).listen(0)
  await new Promise(done => server.once('listening', done))
  const file = join(fresh('pass-'), 'pass')
  writeFileSync(file, 'the pod pass\n')
  const keycloak = new Keycloak(`http://127.0.0.1:${(server.address() as any).port}/realms/pavedroads`, file, 'seed')
  const user = (name: string) => [...users.values()].find(u => u.username === name)
  t.after(() => server.close())
  return { keycloak, users, user, log, list, away, realm: `http://127.0.0.1:${(server.address() as any).port}/realms/pavedroads`, file }
}

test('a line opens the door, and without it the door is shut', async t => {
  const f = await fake(t)
  const first = whatOrgSays(org({ 'a-real-account': 4711 }, checkout, security), read)
  assert.equal((await bringInStep(first, f.keycloak, '')).length, 8)
  assert.deepEqual(f.user('a-real-account').federatedIdentities[0].userId, '4711')
  assert.equal(f.user('leila-haddad').credentials.length, 2)
  f.log.length = 0
  assert.deepEqual(await bringInStep(first, f.keycloak, ''), [])
  assert.deepEqual([...f.log], [], 'the second time nothing changes')

  f.user('a-real-account').credentials.push({ id: 'k1', type: 'webauthn' })
  const played = team('checkout', { ...JSON.parse(checkout[1]).members, 'leila-haddad': 'engineer' })
  assert.deepEqual(await bringInStep(whatOrgSays(org({ 'a-real-account': 4711 }, played, security), read), f.keycloak, ''), ['a-real-account is put right'])
  assert.deepEqual(f.user('a-real-account').groups, ['everyone', 'me-a-real-account'], 'the number is still there, the team is not')
  assert.deepEqual(await bringInStep(whatOrgSays(org({ 'b-real-account': 4712 }, played, security), read), f.keycloak, ''), ['a-real-account is out: no line any more', 'b-real-account is new'])
  const gone = f.user('a-real-account')
  assert.deepEqual([gone.enabled, gone.federatedIdentities, gone.groups, gone.credentials], [false, [], [], []])
  assert.ok(f.log.includes('POST /users/a-real-account/logout'))

  assert.deepEqual(await bringInStep(first, f.keycloak, ''), ['a-real-account is put right', 'b-real-account is out: no line any more'])
  assert.deepEqual([gone.enabled, gone.federatedIdentities[0].userId, gone.groups.length], [true, '4711', 4])
})

test('put out by Security stays out, whatever the line says', async t => {
  const f = await fake(t)
  const said = whatOrgSays(org({ 'a-real-account': 4711 }, checkout, security), read)
  await bringInStep(said, f.keycloak, '')
  await f.keycloak.out((await f.keycloak.everybody()).get('owen-price')!, 'now by amara-mensah')
  await bringInStep(said, f.keycloak, '')
  await bringInStep(said, f.keycloak, '')
  assert.equal(f.user('owen-price').enabled, false)
  await f.keycloak.letBackIn((await f.keycloak.everybody()).get('owen-price')!)
  await bringInStep(said, f.keycloak, '')
  assert.equal(f.user('owen-price').enabled, true)
})

test('a guest whose time is over does not become one of us', async t => {
  const f = await fake(t), line = ['guests.yaml', JSON.stringify({ 'an-auditor': { reason: 'yearly audit', until: '2027-01-20' } })] as const
  const step = async (day: string, ...more: (readonly [string, string])[]) => (await bringInStep(whatOrgSays(org({ 'an-auditor': 4712 }, checkout, security, ...more), read, new Date(`${day}T12:00:00Z`)), f.keycloak, '')).filter(l => l.startsWith('an-auditor'))
  const state = () => [f.user('an-auditor').enabled, f.user('an-auditor').groups.toSorted()]
  await step('2026-12-25', line)
  assert.deepEqual(state(), [true, ['guests', 'me-an-auditor']])
  assert.deepEqual(await step('2026-12-26'), ['an-auditor is out: their time as a guest is over'], 'somebody took the line away and forgot the number')
  await step('2026-12-27'); await step('2026-12-28')
  assert.equal(state()[0], false, 'and it stays so')
  await step('2026-12-29', line)
  assert.deepEqual(state(), [true, ['guests', 'me-an-auditor']], 'a new line as a guest counts')
  assert.deepEqual(await step('2027-01-21', line), ['an-auditor is out: their time as a guest is over'])
  await step('2027-01-22')
  assert.equal(state()[0], false)
  await f.keycloak.letBackIn((await f.keycloak.everybody()).get('an-auditor')!)
  await step('2027-01-23')
  assert.deepEqual(state(), [true, ['everyone', 'me-an-auditor']], 'Security let them in')
})

test('a name that changes hands gives the new owner nothing', async t => {
  const f = await fake(t)
  await bringInStep(whatOrgSays(org({ 'a-real-account': 4711 }, checkout, security), read), f.keycloak, '')
  f.user('a-real-account').credentials.push({ id: 'k1', type: 'webauthn' })
  await bringInStep(whatOrgSays(org({ 'a-real-account': 9999 }, checkout, security), read), f.keycloak, '')
  assert.equal(f.user('a-real-account').federatedIdentities[0].userId, '9999')
  assert.deepEqual(f.user('a-real-account').credentials, [])
})

test('a broken file changes nobody in that team, and too many are held', async t => {
  const f = await fake(t)
  await bringInStep(whatOrgSays(org({ 'a-real-account': 4711 }, checkout, security), read), f.keycloak, '')
  const broken = whatOrgSays(org({ 'a-real-account': 4711 }, ['teams/checkout.yaml', '{ not yaml'], team('security', { 'amara-mensah': 'security', 'daniel-cho': 'approver' })), read)
  assert.deepEqual(await bringInStep(broken, f.keycloak, ''), ['daniel-cho is put right'])
  assert.equal(f.user('leila-haddad').enabled, true)
  const three = whatOrgSays(org({ 'a-real-account': 4711 }, team('checkout', { 'sofia-marques': 'approver', 'leila-haddad': { role: 'engineer', playedBy: 'a-real-account' } }), security), read)
  assert.match((await bringInStep(three, f.keycloak, ''))[0], /^HELD.*ben-whitfield,owen-price,yuki-tanaka$/)
  assert.equal(f.user('ben-whitfield').enabled, true)
  assert.equal((await bringInStep(three, f.keycloak, 'ben-whitfield,owen-price,yuki-tanaka')).length, 3)
  assert.equal(f.user('ben-whitfield').enabled, false)
  await assert.rejects(bringInStep(whatOrgSays(org({}, checkout, security), read), f.keycloak, ''), /accounts.yaml is empty/)
})

test('the second way starts the same image as the first, and that image has its program built in', () => {
  const image = (file: string) => /image: (\S+\/pavedroads\/people\S*)/.exec(readFileSync(join(import.meta.dirname, '..', file), 'utf8'))?.[1]
  assert.match(image('30-people.yaml')!, /^store\.pavedroads\.internal\/.*@sha256:[0-9a-f]{64}$/)
  assert.equal(image('files-only.yaml'), image('30-people.yaml'))
  assert.match(readFileSync(join(import.meta.dirname, '../files-only.yaml'), 'utf8'), /args: \[files, /)
})

test('the second way: everybody goes into files before Keycloak starts, and whoever Security put out stays out', async () => {
  const folder = fresh('files-')
  mkdirSync(join(folder, 'company-org-x/teams'), { recursive: true }); mkdirSync(join(folder, 'to'))
  for (const [path, text] of org({ 'a-real-account': 4711, 'an-auditor': 4712 }, checkout, security)) writeFileSync(join(folder, 'company-org-x', path), text)
  execFileSync('tar', ['-czf', join(folder, 'org.tgz'), '-C', folder, 'company-org-x'])
  writeFileSync(join(folder, 'seed'), 'seed\n')
  const write = () => spawnSync(process.execPath, ['--import', './no-network.ts', 'main.ts', 'files', join(import.meta.dirname, '..'), join(folder, 'to')], { cwd: import.meta.dirname, encoding: 'utf8', env: { ...process.env, ORG_TGZ: join(folder, 'org.tgz'), SEED_FILE: join(folder, 'seed'), OUT_FILE: join(folder, 'out') } })
  for (const list of [undefined, '- owen-price\n', 'owen-price: {']) {
    if (list) writeFileSync(join(folder, 'out'), list)
    const no = write()
    assert.deepEqual([no.status, readdirSync(join(folder, 'to'))], [1, []], 'without a list that somebody can read nobody comes in')
    assert.match(no.stdout, /Nobody can tell whom Security put out, so nobody comes in/)
  }
  writeFileSync(join(folder, 'out'), 'owen-price: "2026-12-25T03:00:00.000Z by amara-mensah"\nan-auditor: was a guest\nsofia-marques: was a guest\n')
  assert.equal(write().status, 0)
  const written = (name: string) => JSON.parse(readFileSync(join(folder, 'to', name), 'utf8'))
  const { users } = written('pavedroads-users-1.json'), groups = written('pavedroads-realm.json').groups.map((g: any) => `/${g.name}`)
  assert.equal(users.length, 9)
  assert.deepEqual(users.filter((u: any) => !u.enabled).map((u: any) => u.username).sort(), ['an-auditor', 'owen-price'], 'a former guest who is in a team now comes in')
  assert.deepEqual(users.find((u: any) => u.username === 'a-real-account').federatedIdentities, [{ identityProvider: 'github', userId: '4711', userName: '4711' }])
  for (const u of users) for (const g of u.groups) assert.ok(groups.includes(g), `Keycloak refuses a person whose group ${g} does not exist`)
  assert.ok(written('pavedroads-users-0.json').users.length)
})

test('the whole program: reads company-org, brings the sign-in in step, and carries out a signed order once', async t => {
  const f = await fake(t), folder = fresh('main-'), { publicKey, privateKey } = generateKeyPairSync('ed25519')
  mkdirSync(join(folder, 'company-org-x/teams'), { recursive: true })
  for (const [path, text] of org({ 'a-real-account': 4711 }, checkout, security)) writeFileSync(join(folder, 'company-org-x', path), text)
  writeFileSync(join(folder, 'seed'), 'seed\n')
  writeFileSync(join(folder, 'keys.json'), JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'calls', alg: 'EdDSA' }] }))
  const port = await freePort()
  const child = spawn(process.execPath, ['--import', './no-network.ts', 'main.ts'], {
    cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ORG_TGZ: join(folder, 'org.tgz'), REALM: f.realm, PASS_FILE: f.file, SEED_FILE: join(folder, 'seed'), AGREED_FILE: join(folder, 'none'), OUT_LIST: `${new URL(f.realm).origin}/the-list`, CLUSTER_PASS_FILE: f.file, SIGNERS_FILE: join(folder, 'keys.json'), PORT: String(port), EVERY_MS: '50' },
  })
  t.after(() => child.kill())
  let said = ''
  child.stdout.on('data', d => { said += d })
  for (let i = 0; i < 200 && !said; i++) await new Promise(done => setTimeout(done, 50))
  await new Promise(done => setTimeout(done, 300))
  assert.deepEqual(said.match(/"text":".*?"/g), ['"text":"github.com does not answer: EAI_AGAIN"'], 'once, and with a name')
  execFileSync('tar', ['-czf', join(folder, 'org-new.tgz'), '-C', folder, 'company-org-x']); renameSync(join(folder, 'org-new.tgz'), join(folder, 'org.tgz'))
  for (let i = 0; i < 200 && f.users.size < 8; i++) await new Promise(done => setTimeout(done, 50))
  assert.equal(f.users.size, 8, said)
  for (let i = 0; i < 200 && !said.includes('it works again'); i++) await new Promise(done => setTimeout(done, 50))      // the first look is over. From here on only an order asks Keycloak
  const b = (d: any) => Buffer.from(JSON.stringify(d)).toString('base64url'), now = Math.floor(Date.now() / 1000)
  const order = (more: any = {}, typ = 'order+jwt') => { const p = `${b({ alg: 'EdDSA', kid: 'calls', typ })}.${b({ iss: 'pave-approval', aud: 'people', iat: now, exp: now + 60, jti: randomUUID(), order: 'out', name: 'owen-price', by: 'amara-mensah', ...more })}`; return `${p}.${sign(null, Buffer.from(p), privateKey).toString('base64url')}` }
  const send = async (paper: string) => (await fetch(`http://127.0.0.1:${port}/v1/orders`, { method: 'POST', body: paper })).status
  for (let i = 0; i < 100 && (await fetch(`http://127.0.0.1:${port}/ready`)).status !== 200; i++) await new Promise(done => setTimeout(done, 50))
  const paper = order()
  f.away.now = true
  assert.equal(await send(paper), 503, 'Pave brings it again')
  f.away.after = 200
  assert.deepEqual(await Promise.all([send(paper), new Promise(done => setTimeout(done, 100)).then(() => send(paper))]), [503, 503], 'Pave waits five seconds and brings it again while we still try: that is not done yet')
  Object.assign(f.away, { now: false, after: 0 })
  assert.equal(f.user('owen-price').enabled, true)
  assert.deepEqual((await Promise.all([send(paper), send(paper)])).sort(), [200, 409], `an order is not lost because the sign-in started anew in that minute, and it is carried out once: ${said}`)
  assert.equal(f.user('owen-price').enabled, false)
  assert.equal(said.split('owen-price was put out by').length, 2)
  assert.match(f.list.out!, /^owen-price: "20.* by amara-mensah"\n$/, 'the second way of the sign-in reads it there')
  assert.equal(await send(paper), 409)
  assert.equal(await send(order({ aud: 'pave' })), 403)
  assert.equal(await send(order({}, 'call+jwt')), 403)
  assert.equal(await send(order({ order: 'admin' })), 400)
  assert.equal(await send(order({ name: 'nobody-of-ours' })), 404)
  assert.equal(await send(order({ iat: now - 200, exp: now - 100 })), 403, 'its time is over')
  assert.equal(await send(order({ iat: now + 5, exp: now + 600 })), 200, 'how long a paper lives is written in it, and nowhere here')
  const changes = f.log.length
  assert.equal(await send(order({ order: 'in', name: 'yuki-tanaka' })), 200)
  assert.deepEqual([f.user('yuki-tanaka').enabled, f.log.slice(changes)], [true, []], 'whoever is not out stays signed in when somebody lets them in')
  // Let in again: whoever hears "done" can sign in from then on. While GitHub is silent nobody can read their line, so it is not done yet.
  renameSync(join(folder, 'org.tgz'), join(folder, 'org-away.tgz'))
  const back = order({ order: 'in' })
  assert.deepEqual([await send(back), await send(back), f.user('owen-price').enabled], [503, 503, false])
  renameSync(join(folder, 'org-away.tgz'), join(folder, 'org.tgz'))
  assert.deepEqual([await send(back), f.user('owen-price').enabled], [200, true])
  assert.match(said, /owen-price was put out by amara-mensah/)
  assert.equal(said.split('it works again').length, 2)
  const { publicKey: another } = generateKeyPairSync('ed25519')
  writeFileSync(join(folder, 'keys.json'), JSON.stringify({ keys: [{ ...another.export({ format: 'jwk' }), kid: 'calls', alg: 'EdDSA' }] }))
  assert.equal(await send(order({ order: 'in' })), 403, 'the approval machine has a new key, and the old one counts no more')
  const proved = async (n: string) => (await (await fetch(`http://127.0.0.1:${port}/v1/proved/${n}`)).json() as any).proved
  assert.deepEqual([await proved('815'), await proved('816'), await proved('4711')], [true, false, false], 'who tried to come in without a line has proved their number')
})
