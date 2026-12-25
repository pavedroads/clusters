// For tests only: signs an invented person in without a browser, by filling in the same two forms a person would.
// node check/sign-in-as.ts leila-haddad            prints a pass for pave
// node check/sign-in-as.ts leila-haddad riti       prints a pass for OpenRiti's interface
// node check/sign-in-as.ts leila-haddad by-hand    prints the password and the code of this half minute, to type into a browser
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { codeAt, standIn } from '../people/stand-in.ts'

export const issuer = process.env.ISSUER ?? 'http://login.pavedroads.localhost:7080/realms/pavedroads'
export const back: Record<string, string> = { pave: 'http://127.0.0.1/callback', riti: 'http://127.0.0.1:55152/auth-callback', approval: 'http://approve.pavedroads.localhost:7080/signed-in' }

export const jar = new Map<string, string>()
const lookup = (_: string, options: any, done: any) => options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)

export function open(address: string, form?: Record<string, string>, more: Record<string, string> = {}): Promise<{ status: number, to?: string, text: string }> {
  return new Promise((done, failed) => {
    const body = form && new URLSearchParams(form).toString()
    http.request(address, {
      method: body ? 'POST' : 'GET', lookup: lookup as any,
      headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...more, ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {}) },
    }, async answer => {
      let text = ''
      for await (const part of answer) text += part
      for (const line of answer.headers['set-cookie'] ?? []) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(line)!; v ? jar.set(k, v) : jar.delete(k) }
      done({ status: answer.statusCode!, to: answer.headers.location, text })
    }).on('error', failed).end(body)
  })
}

export const formOn = (page: string, id: string) => {
  const tag = [...page.matchAll(/<form[^>]*>/g)].map(m => m[0]).find(t => t.includes(`id="${id}"`))
  if (!tag) throw new Error(`The page has no form ${id}. It says: ${page.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)}`)
  return /action="([^"]+)"/.exec(tag)![1].replaceAll('&amp;', '&')
}

export async function signInAs(name: string, seed: string, client = 'pave'): Promise<any> {
  jar.clear()
  const verifier = randomBytes(32).toString('base64url'), state = randomBytes(8).toString('hex'), own = standIn(seed, name)
  const first = await open(`${issuer}/protocol/openid-connect/auth?${new URLSearchParams({
    client_id: client, response_type: 'code', scope: 'openid', redirect_uri: back[client], state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`)
  const second = await open(formOn(first.text, 'kc-form-login'), { username: name, password: own.password })
  const form = formOn(second.text, 'kc-otp-login-form')
  let third = await open(form, { otp: codeAt(own.secret) })
  if (third.status === 200) {
    // A code counts once. If it was used a moment ago, the next one comes with the next half minute.
    await new Promise(done => setTimeout(done, 30_500 - Date.now() % 30_000))
    third = await open(formOn(third.text, 'kc-otp-login-form'), { otp: codeAt(own.secret) })
  }
  const url = new URL(third.to ?? 'http://no/')
  if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) throw new Error(`No code came back: ${third.status} ${third.to ?? ''}`)
  const answer = await open(`${issuer}/protocol/openid-connect/token`, { grant_type: 'authorization_code', client_id: client, code: url.searchParams.get('code')!, redirect_uri: back[client], code_verifier: verifier })
  if (answer.status !== 200) throw new Error(`${answer.status} ${answer.text.slice(0, 300)}`)
  return JSON.parse(answer.text)
}

if (import.meta.main) {
  const [name, client] = process.argv.slice(2)
  const seed = readFileSync(process.env.SEED_FILE ?? '/srv/secrets/sign-in/seed', 'utf8').trim()
  if (client === 'by-hand') { const own = standIn(seed, name); console.log(`${name}\n${own.password}\n${codeAt(own.secret)}   for ${30 - Math.floor(Date.now() / 1000) % 30} more seconds`) }
  else console.log((await signInAs(name, seed, client)).access_token)
}
