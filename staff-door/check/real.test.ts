// In the real cluster, through the real door, gateway and sign-in. try.sh runs it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { formOn, jar, open } from '../../sign-in/check/sign-in-as.ts'
import { codeAt, standIn } from '../../sign-in/people/stand-in.ts'

const seed = readFileSync(process.env.SEED_FILE!, 'utf8').trim()
const team = 'http://practice-team.staff.development.pavedroads.localhost:7080', staff = 'http://practice-staff.staff.development.pavedroads.localhost:7080', everybody = 'http://practice-public.development.pavedroads.localhost:7080'
const browser = { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none' }
const reads = (page: { text: string }) => /<p id="who">([^<]*)/.exec(page.text)?.[1]

/** Opens a page as a browser does. On the way it fills in the two forms of the sign-in. */
async function openAs(name: string, address: string) {
  const { password, secret } = standIn(seed, name)
  let page = await open(address, undefined, browser), at = address
  for (let n = 0; n < 15; n++) {
    if (page.to) { at = new URL(page.to, at).href; page = await open(at, undefined, browser) }
    else if (page.text.includes('kc-form-login')) page = await open(formOn(page.text, 'kc-form-login'), { username: name, password })
    else if (page.text.includes('kc-otp-login-form')) {
      const form = formOn(page.text, 'kc-otp-login-form')
      page = await open(form, { otp: codeAt(secret) })
      // A code counts once. If it was used a moment ago, the next one comes with the next half minute.
      if (!page.to) { await new Promise(done => setTimeout(done, 30_500 - Date.now() % 30_000)); page = await open(formOn(page.text, 'kc-otp-login-form'), { otp: codeAt(secret) }) }
    } else return { ...page, at }
  }
  throw new Error(`no end at ${at}`)
}

test('without a sign-in a browser goes to the sign-in, and a program reads a sentence', async () => {
  jar.clear()
  const page = await open(team, undefined, browser)
  assert.equal(page.status, 303)
  assert.match(page.to!, /^http:\/\/login\.pavedroads\.localhost:7080\/realms\/pavedroads\//)
  const program = await open(team)
  assert.equal(program.status, 401)
  assert.match(JSON.parse(program.text).message, /^Sign in first/)
})

test('a name from outside counts for nothing at both gateways', async () => {
  jar.clear()
  assert.equal((await open(team, undefined, { 'x-pavedroads-person': 'chloe-dubois' })).status, 401)
  assert.equal(reads(await open(everybody, undefined, { 'x-pavedroads-person': 'chloe-dubois' })), 'nobody')
})

test('Chloe opens the page of Settlement, and the app reads who is there', async () => {
  jar.clear()
  const page = await openAs('chloe-dubois', `${team}/days?day=2026-12-25`)
  assert.deepEqual([page.status, reads(page), page.at], [200, 'chloe-dubois', `${team}/days?day=2026-12-25`])
  assert.equal(reads(await openAs('chloe-dubois', staff)), 'chloe-dubois', 'and a page for all of ours, without a second sign-in')
})

test('Leila from Checkout does not, reads who may, and stays Leila whatever she sends', async () => {
  jar.clear()
  const page = await openAs('leila-haddad', team)
  assert.equal(page.status, 403)
  assert.match(page.text, /This page is for Settlement/)
  assert.equal(reads(await openAs('leila-haddad', staff)), 'leila-haddad')
  // She is signed in now, and calls herself Chloe. The gateway writes the true name over it.
  assert.equal(reads(await open(staff, undefined, { ...browser, 'x-pavedroads-person': 'chloe-dubois' })), 'leila-haddad')
  assert.equal(reads(await open(staff, undefined, { ...browser, 'x-pavedroads-person': ['chloe-dubois', 'marta-nowak'] as any })), 'leila-haddad')
})
