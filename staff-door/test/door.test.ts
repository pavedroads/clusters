import assert from 'node:assert/strict'
import { connect } from 'node:net'
import { after, before, beforeEach, test } from 'node:test'
import { Door } from '../door.ts'
import { mayCome, Pages, pagesIn } from '../pages.ts'
import { Seal } from '../seal.ts'
import type { SignIn } from '../sign-in.ts'
import { Browser, client, host, route, world } from './world.ts'

let w: Awaited<ReturnType<typeof world>>
const atTheEnd: (() => unknown)[] = []
after(() => { for (const work of atTheEnd.reverse()) work() })
const DESK = 'desk-payouts.staff.production', LUNCH = 'lunch.staff.development', PREVIEW = 'refunds-pr-41.staff.development'
before(async () => {
  w = await world(work => atTheEnd.push(work), [route(host(DESK), 'team-settlement'), route(host(LUNCH), 'staff'), route(host(PREVIEW), 'staff')])
})
beforeEach(() => { w.seen.length = 0; w.keycloak.up = true; w.keycloak.lie = {} })

test('Leila opens the desk of payouts', async () => {
  const leila = new Browser(), page = await leila.openAs('leila-haddad', w.page(DESK))
  assert.equal(page.status, 403)
  assert.match(page.text, /<h1>This page is for Settlement<\/h1>/)
  assert.match(page.text, /signed in as Leila Haddad/)
  assert.match(page.text, /pave team add leila-haddad/)
  assert.deepEqual(w.seen, [], 'payouts never saw the request')
})

test('Chloe from Settlement opens it, comes back to the very page she wanted, and the app reads who is there', async () => {
  const chloe = new Browser(), page = await chloe.openAs('chloe-dubois', w.page(DESK, '/days/2026-12-25?open=yes'))
  assert.deepEqual([page.status, page.text, page.url], [200, 'Hello chloe-dubois', w.page(DESK, '/days/2026-12-25?open=yes')])
  assert.deepEqual(w.seen.map(one => [one.path, one.person]), [['/days/2026-12-25?open=yes', 'chloe-dubois']])
  assert.equal((await chloe.one(w.page(DESK))).status, 200, 'the next click asks nobody')
})

test('without a sign-in a browser is sent to the sign-in, and a program reads one sentence', async () => {
  const first = await new Browser().one(w.page(DESK))
  assert.equal(first.status, 303)
  assert.ok(first.headers.location!.startsWith(`${w.keycloak.issuer}/protocol/openid-connect/auth?client_id=staff-door&`))
  const program = await new Browser().one(w.page(DESK), { headers: { accept: '*/*' } })
  assert.equal(program.status, 401)
  assert.match(JSON.parse(program.text).message, /^Sign in first\./)
  assert.match(JSON.parse(program.text).page, /\/no\/sign-in-again\/$/)
  assert.deepEqual(w.seen, [])
})

test('a name that somebody writes into the header himself counts for nothing', async () => {
  const nobody = await new Browser().one(w.page(DESK), { headers: { 'x-pavedroads-person': 'chloe-dubois', accept: '*/*' } })
  assert.equal(nobody.status, 401)
  const leila = new Browser()
  await leila.openAs('leila-haddad', w.page(LUNCH))
  assert.equal((await leila.one(w.page(LUNCH), { headers: { 'x-pavedroads-person': 'chloe-dubois' } })).text, 'Hello leila-haddad')
})

test('a page for staff and a preview open for everybody of ours, and not for a guest', async () => {
  for (const [who, status] of [['leila-haddad', 200], ['an-owner', 200], ['an-auditor', 403]] as const) for (const page of [LUNCH, PREVIEW]) assert.equal((await new Browser().openAs(who, w.page(page))).status, status, `${who} at ${page}`)
  assert.match((await new Browser().openAs('an-auditor', w.page(LUNCH))).text, /This page is for our own people/)
})

test('a page for two teams opens for the people of both, and the no names both', async () => {
  const page = host('risk.staff.production')
  w.routes.push(route(page, 'team-checkout.team-settlement')); await new Promise(done => setTimeout(done, 300))
  for (const who of ['leila-haddad', 'chloe-dubois']) assert.equal((await new Browser().openAs(who, w.page('risk.staff.production'))).status, 200, who)
  const owner = await new Browser().openAs('an-owner', w.page('risk.staff.production'))
  assert.equal(owner.status, 403)
  assert.match(owner.text, /This page is for Checkout and Settlement/)
  w.routes.pop()
})

test('an owner is no exception at the page of a team', async () => {
  assert.equal((await new Browser().openAs('an-owner', w.page(DESK))).status, 403)
  assert.deepEqual(w.seen, [])
  // A word is compared as a whole, and a word that we don't know opens nothing.
  for (const [who, groups] of [['team-settlement', ['settlement-engineer', 'everyone']], ['settlement', ['settlement']], ['staff', ['guests', 'staff']], ['', ['everyone', '']], ['public', ['public', 'everyone']], ['team-', ['']], ['team-checkout.', ['settlement', '']]] as [string, string[]][]) assert.equal(mayCome(who, groups), false, who)
})

test('a visit to one page opens no other page', async () => {
  const leila = new Browser()
  await leila.openAs('leila-haddad', w.page(LUNCH))
  const visit = leila.cookies(new URL(w.page(LUNCH)).host).get('__Host-visit')!
  const other = new Browser()
  other.cookies(new URL(w.page(PREVIEW)).host).set('__Host-visit', visit)
  assert.equal((await other.one(w.page(PREVIEW))).status, 303)
})

test('the cookie holds no token of the sign-in, and only this address and no script can read it', async () => {
  const chloe = new Browser()
  await chloe.openAs('chloe-dubois', w.page(DESK))
  const visit = chloe.cookies(new URL(w.page(DESK)).host).get('__Host-visit')!
  const inside = JSON.parse(Buffer.from(visit.split('.')[1]!, 'base64url').toString())
  assert.deepEqual(Object.keys(inside).sort(), ['aud', 'exp', 'full', 'groups', 'iat', 'sub'])
  assert.equal(inside.exp - inside.iat, 300)
  const line = (await new Browser().one(w.page(DESK))).headers['set-cookie']![0]!
  for (const word of ['__Host-', 'Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(line.includes(word), word)
  assert.ok(!line.includes('Domain'))
})

test('signing out works, here and at the sign-in', async () => {
  const chloe = new Browser()
  await chloe.openAs('chloe-dubois', w.page(DESK))
  const page = await chloe.open(w.page(DESK, '/.pavedroads/sign-out'))
  assert.deepEqual([page.status, page.url], [200, w.page('door.staff.production', '/signed-out')])
  assert.match(page.text, /You are signed out/)
  assert.match((await chloe.open(w.page(DESK))).text, /Sign in to Paved Roads/)
})

test('when the sign-in is down, nobody new comes in, and the page says so', async () => {
  const chloe = new Browser(), login = await chloe.open(w.page(DESK)), back = (await chloe.one(`${login.url}&i-am=chloe-dubois`)).headers.location!
  w.keycloak.up = false
  const page = await chloe.open(back)
  assert.equal(page.status, 503)
  assert.match(page.text, /The sign-in does not answer/)
  assert.deepEqual(w.seen, [])
})

test('when this program is down, nobody comes in, also not with a visit, and after its start the visit counts again', async () => {
  const chloe = new Browser()
  await chloe.openAs('chloe-dubois', w.page(DESK))
  w.seen.length = 0
  await w.stop()
  assert.equal((await chloe.one(w.page(DESK))).status, 503)
  assert.deepEqual(w.seen, [])
  await w.run()
  assert.equal((await chloe.one(w.page(DESK))).status, 200)
})

test('a code that somebody else caught opens nothing', async () => {
  const chloe = new Browser(), login = await chloe.open(w.page(DESK)), back = (await chloe.one(`${login.url}&i-am=chloe-dubois`)).headers.location!
  const thief = new Browser(), page = await thief.open(back)
  assert.equal(page.status, 400)
  assert.match(page.text, /Your browser forgot the sign-in/)
  // The thief has a sign-in of their own under way, and brings the code of Chloe into it.
  const own = await thief.open(w.page(DESK)), mine = new URL(back), state = new URL(own.url).searchParams.get('state')!
  mine.searchParams.set('state', state)
  assert.equal((await thief.open(mine.href)).status, 401)
  assert.deepEqual(w.seen, [])
})

test('a token for somebody else, from somebody else or without a name is no sign-in', async () => {
  for (const lie of [{ nonce: 'another' }, { aud: 'pave' }, { iss: 'http://elsewhere.example' }, { preferred_username: 'chloe dubois' }, { exp: 1 }]) {
    w.keycloak.lie = lie
    assert.equal((await new Browser().openAs('chloe-dubois', w.page(DESK))).status, 401, JSON.stringify(lie))
  }
  assert.deepEqual(w.seen, [])
})

test('an answer that names another sign-in, or none, is no answer', async () => {
  for (const iss of ['http://elsewhere.example/realms/pavedroads', '']) {
    const chloe = new Browser(), login = await chloe.open(w.page(DESK)), back = new URL((await chloe.one(`${login.url}&i-am=chloe-dubois`)).headers.location!)
    if (iss) back.searchParams.set('iss', iss); else back.searchParams.delete('iss')
    assert.equal((await chloe.open(back.href)).status, 401)
  }
  assert.deepEqual(w.seen, [])
})

test('each sign-in has secrets of its own', async () => {
  const [one, two] = await Promise.all([1, 2].map(async () => new URL((await new Browser().one(w.page(DESK))).headers.location!).searchParams))
  for (const word of ['state', 'nonce', 'code_challenge']) {
    assert.ok(one!.get(word)!.length > 20, word)
    assert.notEqual(one!.get(word), two!.get(word), word)
  }
})

test('the way back leads only to a page that sent somebody away', async () => {
  const home = w.page('door.staff.production', '/signed-in')
  for (const state of ['', 'x', 'eyJhbGciOiJub25lIn0.eyJwYWdlIjoiZWxzZXdoZXJlLmV4YW1wbGUifQ.']) assert.equal((await new Browser().one(`${home}?state=${state}&code=1`)).status, 400)
  const { searchParams } = new URL((await new Browser().one(w.page(LUNCH))).headers.location!)
  assert.equal((await new Browser().one(`${home}?state=${searchParams.get('state')}&code=1`)).status, 400, 'a start in development does not end in production')
  assert.deepEqual(client.redirectUris.filter((uri: string) => !/^http:\/\/door\.staff\.(development|staging|production)\.pavedroads\.localhost:7080\/signed-in$/.test(uri)), [])
})

test('strange letters in an address break nothing', async () => {
  const chloe = new Browser()
  for (const path of ['/caf%C3%A9?a=%0d%0aSet-Cookie:%20x=1', '/%00', '//elsewhere.example/', '/\\elsewhere.example', `/${'a'.repeat(3_000)}`]) {
    const page = await chloe.openAs('chloe-dubois', w.page(DESK, path))
    assert.equal(page.status, 200, path)
    assert.equal(new URL(page.url).host, new URL(w.page(DESK)).host)
    chloe.jar.clear()
  }
  const raw = await new Promise<string>(done => { const line = connect(Number(new URL(w.page(DESK)).port), '127.0.0.1', () => line.end(Buffer.from(`GET /caf\xe9\xff HTTP/1.1\r\nHost: ${new URL(w.page(DESK)).host}\r\nAccept: text/html\r\nConnection: close\r\n\r\n`, 'latin1'))); let all = ''; line.on('data', part => { all += part }).on('close', () => done(all)) })
  assert.match(raw, /^HTTP\/1\.1 400 /)
  assert.equal((await chloe.one(w.page(DESK))).status, 303, 'the program still stands')
})

test('two tabs at once: both open', async () => {
  const chloe = new Browser(), one = await chloe.open(w.page(DESK, '/one')), two = await chloe.open(w.page(DESK, '/two'))
  assert.equal((await chloe.open(`${one.url}&i-am=chloe-dubois`)).url, w.page(DESK, '/one'))
  assert.equal((await chloe.open(`${two.url}&i-am=chloe-dubois`)).text, 'Hello chloe-dubois')
})

test('a button on the page of another app presses nothing here', async () => {
  const chloe = new Browser(), send = (headers: Record<string, string>) => chloe.one(w.page(DESK, '/pay'), { method: 'POST', body: 'a=1', headers })
  await chloe.openAs('chloe-dubois', w.page(DESK))
  w.seen.length = 0
  const own = w.page(DESK, '')
  for (const headers of [{ 'sec-fetch-site': 'same-site', origin: w.page('merchant-app.production', '') }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': '', origin: 'null' }, { 'sec-fetch-site': '' }]) assert.equal((await send(headers as any)).status, 403)
  assert.equal(w.seen.length, 0)
  assert.equal((await send({ 'sec-fetch-site': 'same-origin', origin: own })).status, 200)
  assert.equal((await send({ 'sec-fetch-site': '', origin: own })).status, 200)
  assert.deepEqual(w.seen.map(one => [one.method, one.all]), [['POST', 3], ['POST', 3]])
})

test('who may come follows from the route, within a second, and two answers let nobody in', async () => {
  const chloe = new Browser(), at = w.routes.findIndex(one => one.spec!.hostnames![0] === host(LUNCH)), wait = () => new Promise(done => setTimeout(done, 400))
  assert.equal((await chloe.openAs('chloe-dubois', w.page(LUNCH))).status, 200)
  w.routes[at] = route(host(LUNCH), 'team-checkout'); await wait()
  assert.equal((await chloe.one(w.page(LUNCH), { headers: { accept: '*/*' } })).status, 403)
  w.routes[at] = route(host(LUNCH), 'staff'); w.routes.push(route(host(LUNCH), 'team-checkout', 'a second one')); await wait()
  assert.equal((await chloe.one(w.page(LUNCH))).status, 404)
  w.routes.pop(); await wait()
  assert.equal((await chloe.one(w.page(LUNCH))).status, 200)
  assert.deepEqual([...pagesIn([{ metadata: { name: 'x' }, spec: { hostnames: ['a'] } }]).values()].map(one => one.who), [''], 'a route without the label opens nothing')
})

test('the lines name who came in and who was refused, and hold no code, no cookie and no address with a question', async () => {
  await new Browser().openAs('leila-haddad', w.page(DESK, '/days?account=12345678'))
  const said = w.lines.join('')
  assert.match(said, /"text":"signed in","who":"leila-haddad"/)
  assert.match(said, /"text":"refused","who":"leila-haddad","page":"desk-payouts/)
  assert.doesNotMatch(said, /12345678|code=|eyJ|__Host/)
})

// What needs a clock runs without the network.
const clock = async (groups: string[], who = 'team-settlement') => {
  let now = Date.parse('2026-12-25T03:00:00Z')
  const seal = new Seal('k'.repeat(48), () => now), pages = new Pages(async () => [route('desk.staff.production.pavedroads.localhost', who)])
  const door = new Door({ pages, seal, signIn: { address: () => 'http://sign-in/' } as unknown as SignIn, address: 'pavedroads.localhost:7080', now: () => now })
  const desk = 'desk.staff.production.pavedroads.localhost', visit = await seal.close('visit', desk, 300, { sub: 'chloe-dubois', full: 'Chloe Dubois', groups })
  const ask = async (seconds: number, method = 'GET', headers = {}) => { now = Date.parse('2026-12-25T03:00:00Z') + seconds * 1000; return (await door.answer({ method, path: '/', headers: { host: `${desk}:7080`, accept: 'text/html', cookie: `a=1; __Host-visit=${visit}`, ...headers } })) }
  return { ask, seal, door, desk }
}

test('a visit is renewed in its second half without a click, and is over after five minutes', async () => {
  const { ask } = await clock(['settlement'])
  assert.deepEqual([(await ask(0)).status, (await ask(149)).status, (await ask(151)).status, (await ask(400)).status], [200, 200, 303, 303])
  const script = { 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin' }
  assert.deepEqual([(await ask(290, 'GET', script)).status, (await ask(301, 'GET', script)).status], [200, 401], 'a script on the page can use its five minutes to the end')
})

test('a form that comes too late: nothing is sent, and the page says what to do', async () => {
  const { ask } = await clock(['settlement']), late = await ask(301, 'POST', { 'sec-fetch-site': 'same-origin' })
  assert.equal(late.status, 401)
  assert.match(late.body, /Nothing was sent, and nothing has changed/)
  assert.equal((await ask(290, 'POST', { 'sec-fetch-site': 'same-origin' })).status, 200)
})

test('a no rests on a fresh look at the teams', async () => {
  const { ask } = await clock(['checkout'])
  assert.deepEqual([(await ask(5)).status, (await ask(20)).status], [403, 303], 'they may have joined the team a moment ago')
})

test('a cookie that we did not sign, or signed for something else, is none', async () => {
  const { seal, door, desk } = await clock(['settlement']), what = { sub: 'chloe-dubois', full: 'x', groups: ['settlement'], verifier: 'v', id: 'i' }
  const other = new Seal('x'.repeat(48), () => Date.parse('2026-12-25T03:00:00Z'))
  for (const [name, value] of [['of another cluster', await other.close('visit', desk, 300, what)], ['a start', await seal.close('start', desk, 300, what)], ['for another page', await seal.close('visit', 'lunch.staff.production.pavedroads.localhost', 300, what)], ['not signed', `eyJhbGciOiJub25lIiwidHlwIjoidmlzaXQifQ.${Buffer.from(JSON.stringify({ ...what, aud: desk, exp: 9e9, iat: 1 })).toString('base64url')}.`]] as const) {
    assert.equal((await door.answer({ method: 'GET', path: '/', headers: { host: desk, accept: 'text/html', cookie: `__Host-visit=${value}` } })).status, 303, name)
  }
  assert.throws(() => new Seal('short'), /missing or too short/)
})
