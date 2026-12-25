// A small world for the tests: a played Keycloak, a played gateway in front of played apps, and browsers. The program itself runs as in the cluster.
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http, { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { Route } from '../pages.ts'

const near = (path: string): string => readFileSync(`${import.meta.dirname}/../../${path}`, 'utf8')
/** Exactly the client that the real sign-in has. */
export const client = JSON.parse(near('sign-in/pavedroads-realm.json')).clients.find((one: any) => one.clientId === 'staff-door')
/** Exactly the headers that the real gateway shows us. */
export const shown = /headersToForward: \[(.+)\]/.exec(near('gateway/staff.yaml'))![1]!.split(', ')

export const people: Record<string, { name: string, groups: string[] }> = {
  'chloe-dubois': { name: 'Chloe Dubois', groups: ['everyone', 'me-chloe-dubois', 'settlement', 'settlement-engineer'] },
  'leila-haddad': { name: 'Leila Haddad', groups: ['everyone', 'checkout', 'checkout-engineer', 'me-leila-haddad'] },
  'an-owner': { name: 'An Owner', groups: ['everyone', 'me-an-owner', 'platform', 'platform-platform', 'security', 'security-security'] },
  'an-auditor': { name: 'An Auditor', groups: ['guests', 'me-an-auditor'] },
}

const listen = async (server: Server, port = 0): Promise<number> => { await new Promise<void>(done => server.listen(port, '127.0.0.1', done)); return (server.address() as AddressInfo).port }
const text = async (from: IncomingMessage): Promise<string> => { let all = ''; for await (const part of from.setEncoding('utf8')) all += part; return all }
const cookiesOf = (headers: IncomingHttpHeaders) => Object.fromEntries((headers.cookie ?? '').split('; ').map(one => one.split(/=(.*)/s).slice(0, 2)))

export class Keycloak {
  issuer = ''
  up = true
  /** For a test: what the next token says instead. */
  lie: object = {}
  #port = 0
  #codes = new Map<string, URLSearchParams & { who?: string }>()

  async start(address: () => string): Promise<Server> {
    const { publicKey, privateKey } = await generateKeyPair('RS256'), keys = [{ ...await exportJWK(publicKey), kid: 'one', alg: 'RS256', use: 'sig' }]
    const allowed = (uri: string, list: string[]) => list.includes(uri.replace(address(), 'pavedroads.localhost:7080'))
    const server = createServer(async (asked, reply) => {
      const url = new URL(asked.url!, this.issuer), q = url.searchParams, at = url.pathname.split('/').pop()
      const say = (status: number, body: unknown, headers = {}) => reply.writeHead(status, { 'content-type': 'application/json', ...headers }).end(typeof body === 'string' ? body : JSON.stringify(body))
      if (!this.up) return say(503, 'down')
      if (at === 'certs') return say(200, { keys })
      if (at === 'auth') {
        if (q.get('client_id') !== client.clientId || !allowed(q.get('redirect_uri')!, client.redirectUris) || q.get('code_challenge_method') !== 'S256') return say(400, 'Invalid parameter: redirect_uri')
        const who = q.get('i-am') ?? cookiesOf(asked.headers).SSO
        if (!who) return say(200, '<h1>Sign in to Paved Roads</h1>', { 'content-type': 'text/html' })
        const code = randomUUID(), back = new URL(q.get('redirect_uri')!)
        this.#codes.set(code, Object.assign(q, { who }))
        for (const [k, v] of [['state', q.get('state')!], ['iss', this.issuer], ['code', code]] as const) back.searchParams.set(k, v)
        return say(302, '', { location: back.href, 'set-cookie': `SSO=${who}; Path=/; HttpOnly` })
      }
      if (at === 'logout') return allowed(q.get('post_logout_redirect_uri')!, client.attributes['post.logout.redirect.uris'].split('##')) ? say(302, '', { location: q.get('post_logout_redirect_uri')!, 'set-cookie': 'SSO=; Path=/; Max-Age=0' }) : say(400, 'Invalid redirect uri')
      if (at !== 'token') return say(404, 'not here')
      const form = new URLSearchParams(await text(asked)), known = this.#codes.get(form.get('code')!)
      this.#codes.delete(form.get('code')!)
      if (!known || known.get('redirect_uri') !== form.get('redirect_uri') || known.get('code_challenge') !== createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')) return say(400, { error: 'invalid_grant' })
      const { name, groups } = people[known.who!]!
      const now = Math.floor(Date.now() / 1000)
      say(200, { access_token: 'not for us', id_token: await new SignJWT({ iss: this.issuer, aud: client.clientId, iat: now, exp: now + 600, typ: 'ID', azp: client.clientId, nonce: known.get('nonce')!, preferred_username: known.who, name, groups, ...this.lie }).setProtectedHeader({ alg: 'RS256', kid: 'one' }).sign(privateKey) })
    })
    this.#port = await listen(server)
    this.issuer = `http://127.0.0.1:${this.#port}/realms/pavedroads`
    return server
  }
}

export type Answer = { status: number, text: string, url: string, headers: IncomingHttpHeaders }

/** Keeps cookies for each address as a browser does, and follows where it is sent. */
export class Browser {
  jar = new Map<string, Map<string, string>>()
  went: string[] = []

  cookies(host: string): Map<string, string> { return this.jar.get(host) ?? this.jar.set(host, new Map()).get(host)! }

  one(address: string, { method = 'GET', headers = {}, body = '' }: { method?: string, headers?: Record<string, string>, body?: string } = {}): Promise<Answer> {
    const url = new URL(address), mine = this.cookies(url.host)
    return new Promise((done, failed) => http.request({ host: '127.0.0.1', port: url.port, path: url.pathname + url.search, method, agent: false, headers: { host: url.host, accept: 'text/html,*/*', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', cookie: [...mine].map(([k, v]) => `${k}=${v}`).join('; '), ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) } }, async answer => {
      for (const line of answer.headers['set-cookie'] ?? []) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!
        if (name!.startsWith('__Host-') && !(/; Path=\/;/.test(line) && /; Secure/.test(line) && !/Domain/.test(line))) continue
        if (/Max-Age=0(;|$)/.test(line)) mine.delete(name!); else mine.set(name!, value!)
      }
      done({ status: answer.statusCode!, text: await text(answer), url: address, headers: answer.headers })
    }).on('error', failed).end(body))
  }

  async open(address: string): Promise<Answer> {
    this.went = []
    for (let n = 0; n < 12; n++) {
      this.went.push(address)
      const answer = await this.one(address)
      if (!answer.headers.location) return answer
      address = new URL(answer.headers.location, address).href
    }
    throw new Error(`too many redirects: ${this.went.join(' ')}`)
  }

  /** Opens a page, and signs in when the sign-in asks. */
  async openAs(name: string, address: string): Promise<Answer> {
    const page = await this.open(address)
    return /Sign in to Paved Roads/.test(page.text) ? this.open(`${page.url}&i-am=${name}`) : page
  }
}

export const route = (host: string, who: string, name = host): Route => ({ metadata: { name, labels: { 'pavedroads.dev/open-to': who } }, spec: { hostnames: [host] } })

const ours = 'pavedroads.localhost'
export const host = (name: string): string => `${name}.${ours}`

export async function world(after: (work: () => unknown) => void, routes: Route[]) {
  const folder = mkdtempSync(`${tmpdir()}/staff-door-`)
  after(() => rmSync(folder, { recursive: true, force: true }))
  writeFileSync(`${folder}/key`, createHash('sha256').update(randomUUID()).digest('hex'))
  let address = '', port = 0
  const keycloak = new Keycloak(), seen: { host: string, path: string, method: string, person: unknown, all: number }[] = []
  const list = createServer((_, reply) => reply.end(JSON.stringify({ items: routes })))

  /** Envoy, as kgateway sets it up from gateway/staff.yaml: it asks first, and without an answer nobody gets in. */
  const gateway = createServer(async (asked, reply) => {
    const body = await text(asked), host = asked.headers.host!.split(':')[0]!, own = host.startsWith('door.staff.')
    if (!own && !routes.some(one => one.spec!.hostnames!.includes(host))) return reply.writeHead(404).end()
    const headers: Record<string, string> = { host: asked.headers.host!, 'content-length': '0' }
    for (const name of shown) if (asked.headers[name]) headers[name] = String(asked.headers[name])
    const ask = (headers: http.OutgoingHttpHeaders): Promise<IncomingMessage> => new Promise((done, failed) => http.request({ host: '127.0.0.1', port, path: asked.url, method: asked.method, headers, agent: false }, done).on('error', failed).end())
    try {
      const said = await ask(headers)
      if (said.statusCode !== 200) return void said.pipe(reply.writeHead(said.statusCode!, said.headers))
      said.resume()
      if (own) { const page = await ask(headers); return void page.pipe(reply.writeHead(page.statusCode!, page.headers)) }
      const person = said.headers['x-pavedroads-person'] ?? asked.headers['x-pavedroads-person']
      seen.push({ host, path: asked.url!, method: asked.method!, person, all: body.length })
      reply.end(`Hello ${person}`)
    } catch { reply.writeHead(503).end() }
  })
  address = `${ours}:${await listen(gateway)}`
  const idp = await keycloak.start(() => address), at = await listen(list)
  after(() => { for (const server of [list, gateway, idp]) { server.closeAllConnections(); server.close() } })

  const lines: string[] = []
  let child: ReturnType<typeof spawn> | undefined
  const run = async () => {
    const free = createServer(), health = createServer()
    port = await listen(free); const well = await listen(health); free.close(); health.close()
    child = spawn(process.execPath, [`${import.meta.dirname}/../main.ts`], { env: { ISSUER: keycloak.issuer, ADDRESS: address, KEY_FILE: `${folder}/key`, ROUTES_URL: `http://127.0.0.1:${at}/`, PORT: String(port), HEALTH_PORT: String(well), LOOK_EVERY_MS: '100' } })
    child.stdout!.setEncoding('utf8').on('data', part => lines.push(part)); child.stderr!.setEncoding('utf8').on('data', part => lines.push(part))
    for (let n = 0; n < 100; n++) { if (await fetch(`http://127.0.0.1:${well}/`).then(a => a.ok, () => false)) return; await new Promise(done => setTimeout(done, 50)) }
    throw new Error(`it did not start: ${lines.join('')}`)
  }
  const stop = () => new Promise(done => { child?.once('exit', done); child?.kill('SIGTERM') })
  await run()
  after(() => child?.kill('SIGKILL'))
  return { keycloak, routes, seen, lines, stop, run, page: (host: string, path = '/') => `http://${host}.${address}${path}`, address }
}
