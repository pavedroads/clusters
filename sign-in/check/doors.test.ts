// Tries the doors of the sign-in: those that must open, and those that must stay shut.
// SEED_FILE and ISSUER name the sign-in. With GITHUB (a stand-in) the way through GitHub is tried too.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { back, formOn, issuer, jar, open, signInAs } from './sign-in-as.ts'

const seed = readFileSync(process.env.SEED_FILE!, 'utf8').trim(), github = process.env.GITHUB
const inside = (pass: string) => JSON.parse(Buffer.from(pass.split('.')[1], 'base64url').toString())
const start = (more: Record<string, string> = {}) => `${issuer}/protocol/openid-connect/auth?${new URLSearchParams({
  client_id: 'pave', response_type: 'code', scope: 'openid', redirect_uri: back.pave, state: 's',
  code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'), code_challenge_method: 'S256', ...more,
})}`
async function follow(address: string) {
  jar.clear()
  let page = await open(address)
  for (let n = 0; page.to && n < 10 && !page.to.startsWith(back.pave); n++) page = await open(new URL(page.to, address).href)
  return page
}

test('an invented person comes in, and the pass says who, for whom and how long', async () => {
  const pass = inside((await signInAs('leila-haddad', seed)).access_token)
  assert.equal(pass.iss, issuer)
  assert.equal(pass.preferred_username, 'leila-haddad')
  assert.deepEqual([pass.aud].flat(), ['pave'])
  assert.equal(pass.typ, 'Bearer')
  assert.equal(pass.exp - pass.iat, 600)
  assert.ok(pass.groups.includes('everyone') && pass.groups.includes('checkout-engineer'))
  assert.equal(pass.email, undefined)
})

test('every address that the sign-in names is one that a person reaches, whatever the caller writes about himself', async () => {
  for (const more of [{}, { 'x-forwarded-host': 'elsewhere.example' }] as Record<string, string>[]) {
    const said = JSON.parse((await open(`${issuer}/.well-known/openid-configuration`, undefined, more)).text)
    for (const [name, value] of Object.entries(said)) if (/_(endpoint|uri)$/.test(name)) assert.ok(String(value).startsWith(`${issuer}/`), `${name}: ${value}`)
  }
})

test('a pass for OpenRiti lasts four minutes', async () => {
  const pass = inside((await signInAs('leila-haddad', seed, 'riti')).access_token)
  assert.deepEqual([pass.aud].flat(), ['openriti'])
  assert.equal(pass.exp - pass.iat, 240)
})

test('after signing out nothing is renewed, and the sign-in says so at once', async () => {
  const got = await signInAs('leila-haddad', seed)
  const end = await open(`${issuer}/protocol/openid-connect/logout`, { client_id: 'pave', refresh_token: got.refresh_token })
  assert.ok(end.status < 300, `${end.status} ${end.text}`)
  assert.equal((await open(`${issuer}/protocol/openid-connect/token`, { grant_type: 'refresh_token', client_id: 'pave', refresh_token: got.refresh_token })).status, 400)
})

test('a wrong password opens nothing', async () => {
  await assert.rejects(signInAs('leila-haddad', `${seed} `), /no form kc-otp-login-form/)
})

test('a password sent straight to the sign-in opens nothing', async () => {
  for (const client_id of ['pave', 'admin-cli']) assert.ok((await open(`${issuer}/protocol/openid-connect/token`, { grant_type: 'password', client_id, username: 'leila-haddad', password: 'x' })).status >= 400)
})

test('nobody can make an account, and nobody can lead the code elsewhere', async () => {
  jar.clear()
  await open(start())
  const page = await open(`${issuer}/login-actions/registration?client_id=pave`)
  assert.throws(() => formOn(page.text, 'kc-register-form'))
  assert.equal((await open(start({ redirect_uri: 'http://127.0.0.1/another-place' }))).status, 400)
  assert.equal((await open(start({ client_id: 'approval', redirect_uri: 'http://refunds.development.pavedroads.localhost:7080/signed-in' }))).status, 400)
})

test('a GitHub account that stands in no team file is refused, and hears why', { skip: !github }, async () => {
  await open(`${github}/i-am/815`)
  const page = await follow(start({ kc_idp_hint: 'github' }))
  assert.equal(page.status, 401)
  assert.match(page.text, /stands in no team file/)
})

test('a GitHub account with a line still needs a passkey', { skip: !github }, async () => {
  await open(`${github}/i-am/4711`)
  const page = await follow(start({ kc_idp_hint: 'github' }))
  assert.equal(page.status, 200)
  assert.ok(formOn(page.text, 'register'))
})
