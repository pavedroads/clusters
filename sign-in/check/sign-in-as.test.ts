import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { codeAt, standIn } from '../people/stand-in.ts'

const b = (d: any) => Buffer.from(typeof d === 'string' ? d : JSON.stringify(d)).toString('base64url')
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const now = () => Math.floor(Date.now() / 1000)
const paper = (claims: any) => { const p = `${b({ alg: 'RS256', kid: 'k' })}.${b(claims)}`; return `${p}.${sign('sha256', Buffer.from(p), privateKey).toString('base64url')}` }

// A small sign-in: two forms, cookies, a code that counts once.
async function signIn(t: any, host: string) {
  let ended = false; const codes = new Map<string, any>(), usedOtp = new Set<string>()
  const server = createServer(async (q, a) => {
    let body = ''; for await (const p of q) body += p
    const url = new URL(q.url!, issuer), form = new URLSearchParams(body), path = url.pathname.replace('/realms/pavedroads', '')
    const page = (id: string) => a.writeHead(200, { 'set-cookie': ['AUTH_SESSION_ID=s; Path=/; Secure; HttpOnly'], connection: 'close' }).end(`<html><form id="x" action="/no"></form><form id="${id}" class="c" onsubmit="return true;" action="${issuer}/login-actions/${id}?a=1&amp;${url.search.slice(1).replaceAll('&', '&amp;')}" method="post"></form>`)
    const own = standIn('seed', 'leila-haddad')
    if (path === '/protocol/openid-connect/certs') return a.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] }))
    if (path === '/protocol/openid-connect/userinfo') return a.writeHead(ended ? 401 : 200).end('{}')
    if (path === '/protocol/openid-connect/auth') return page('kc-form-login')
    if (path === '/login-actions/kc-form-login') { assert.equal(q.headers.cookie, 'AUTH_SESSION_ID=s'); return form.get('password') === own.password ? page('kc-otp-login-form') : page('kc-form-login') }
    if (path === '/login-actions/kc-otp-login-form') {
      if (form.get('otp') !== codeAt(own.secret) || usedOtp.has(form.get('otp')!)) return page('kc-otp-login-form')
      usedOtp.add(form.get('otp')!); codes.set('c1', Object.fromEntries(url.searchParams))
      return a.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?state=${url.searchParams.get('state')}&code=c1&iss=${encodeURIComponent(issuer)}` }).end()
    }
    if (path === '/protocol/openid-connect/token') {
      const c = codes.get(form.get('code')!); codes.delete(form.get('code')!)
      if (!c || createHash('sha256').update(form.get('code_verifier')!).digest('base64url') !== c.code_challenge || c.redirect_uri !== form.get('redirect_uri')) return a.writeHead(400).end('{}')
      return a.end(JSON.stringify({ access_token: paper({ iss: issuer, aud: 'pave-approval', typ: 'Bearer', exp: now() + 600, preferred_username: 'leila-haddad' }) }))
    }
    a.writeHead(404).end()
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const issuer = `http://${host}:${(server.address() as any).port}/realms/pavedroads`
  t.after(() => { server.close(); server.closeAllConnections() })
  return { issuer, end: () => { ended = true }, codes }
}

test('an invented person signs in without a browser', async t => {
  const s = await signIn(t, 'login.pavedroads.localhost')
  process.env.ISSUER = s.issuer
  const { signInAs } = await import('./sign-in-as.ts')
  assert.match((await signInAs('leila-haddad', 'seed')).access_token, /^[\w-]+\.[\w-]+\.[\w-]+$/)
  await assert.rejects(signInAs('leila-haddad', 'another seed'), /no form kc-otp-login-form/)
})
