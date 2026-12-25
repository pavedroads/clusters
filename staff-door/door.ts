// The decision, once for each call at the private gateway: may this person come to this page?
// 200 means yes: the call goes on to the app, with the name of the person. Everything else is what the browser gets, and the app never sees the call.
import { randomBytes } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { mayCome, type Page, type Pages } from './pages.ts'
import type { Seal } from './seal.ts'
import { NoAnswer, NotSignedIn, type Person, type SignIn, type Start } from './sign-in.ts'
import * as words from './words.ts'

export type Asked = { method: string, path: string, headers: IncomingHttpHeaders }
export type Said = { status: number, headers: Record<string, string | string[]>, body: string }

/** The header in which the app reads who is there. The gateway writes over whatever a browser sent in it. */
export const PERSON = 'x-pavedroads-person'
/** Two addresses that every page behind this door has. */
export const BACK = '/.pavedroads/signed-in', OUT = '/.pavedroads/sign-out'

// Seconds. Whoever leaves us is out within five minutes. A sign-in may take ten.
const VISIT = 300, START = 600, JUST_NOW = 10

const random = (bytes: number): string => randomBytes(bytes).toString('base64url')
// "__Host-": only this very address can set it. For a browser all our names are one site, so the page of an app could else set it for another one.
const cookie = (name: string, value: string, seconds: number): string => `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`
const cookieOf = (all: string | undefined, name: string): string | undefined => all?.split(/; */).find(one => one.startsWith(`__Host-${name}=`))?.slice(name.length + 8)
const go = (to: string, cookies: string[] = []): Said => ({ status: 303, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...(cookies.length ? { 'set-cookie': cookies } : {}) }, body: '' })

export class Door {
  #pages: Pages
  #seal: Seal
  #signIn: SignIn
  #port: string
  #say: (level: string, text: string, more?: object) => void
  #now: () => number

  constructor(parts: { pages: Pages, seal: Seal, signIn: SignIn, address: string, say?: (level: string, text: string, more?: object) => void, now?: () => number }) {
    this.#pages = parts.pages
    this.#seal = parts.seal
    this.#signIn = parts.signIn
    this.#port = parts.address.split(':')[1] ?? '80'
    this.#say = parts.say ?? (() => {})
    this.#now = parts.now ?? Date.now
  }

  #at(host: string): string { return `http://${host}${this.#port === '80' ? '' : `:${this.#port}`}` }

  async answer({ method, path, headers }: Asked): Promise<Said> {
    const host = (headers.host ?? '').toLowerCase().replace(/:\d+$/, '')
    const cut = path.indexOf('?'), where = cut < 0 ? path : path.slice(0, cut), query = new URLSearchParams(cut < 0 ? '' : path.slice(cut))
    const home = host.replace(/^[^.]+/, 'door')                   // desk-payouts.staff.production… comes back by door.staff.production…
    const people = /text\/html/.test(headers.accept ?? '')
    const show = (status: number, text: words.Words): Said => people
      ? { status, headers: words.pageHeaders, body: words.html(text) }
      : { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: words.json(text) }

    if (host === home) return this.#atHome(home, where, query, show)
    const page = await this.#pages.find(host)
    if (!page?.who) return show(404, words.nobodyOpened)
    if (where === BACK) return this.#back(host, home, query, headers.cookie, show)
    if (where === OUT) return go(this.#signIn.out(`${this.#at(home)}/signed-out`), [cookie('visit', '', 0)])

    const visit = await this.#seal.open('visit', host, cookieOf(headers.cookie, 'visit'))
    const person = visit && { name: visit.sub!, full: String(visit.full), groups: visit.groups as string[] }
    const may = !!person && mayCome(page.who, person.groups), age = visit ? this.#now() / 1000 - visit.iat! : Infinity
    const reads = method === 'GET' || method === 'HEAD', opens = reads && people && (headers['sec-fetch-mode'] ?? 'navigate') === 'navigate'
    // Signing in again needs no click while the browser is signed in. So the second half of a visit renews it, and a no always rests on a fresh look at the teams.
    if (opens && age > (may ? VISIT / 2 : JUST_NOW)) return this.#start(host, home, path)
    if (!person) return show(401, reads ? words.signInFirst(`${this.#at(host)}/`) : words.nothingWasSent(`${this.#at(host)}/`))
    if (!may) {
      this.#say('warn', 'refused', { who: person.name, page: host, openTo: page.who })
      return show(403, words.notForYou(page, person, OUT))
    }
    if (!reads && !this.#fromThisPage(host, headers)) return show(403, words.fromElsewhere)
    return { status: 200, headers: { [PERSON]: person.name }, body: '' }
  }

  /** The cookie alone proves nothing about where a click came from, because the page of another app is the same site for a browser. */
  #fromThisPage(host: string, headers: IncomingHttpHeaders): boolean {
    const from = headers['sec-fetch-site']
    return from ? from === 'same-origin' : headers.origin === this.#at(host)
  }

  async #start(host: string, home: string, path: string): Promise<Said> {
    const start: Start = { id: random(16), verifier: random(32) }
    const to = path.startsWith('/') && path.length < 1_500 ? path : '/'
    const state = await this.#seal.close('state', home, START, { id: start.id, page: host, to })
    return go(this.#signIn.address(`${this.#at(home)}/signed-in`, state, start), [cookie('start', await this.#seal.close('start', host, START, start), START)])
  }

  /** The sign-in knows one address of ours for each environment, not one for each app. From there a person goes back to the page they wanted. */
  async #atHome(home: string, where: string, query: URLSearchParams, show: (status: number, text: words.Words) => Said): Promise<Said> {
    if (where === '/health') return { status: 200, headers: { 'content-type': 'text/plain' }, body: 'well\n' }
    if (where === '/signed-out') return show(200, words.signedOut)
    if (where !== '/signed-in') return show(404, words.nothingHere)
    const state = await this.#seal.open('state', home, query.get('state') ?? undefined)
    return state ? go(`${this.#at(String(state.page))}${BACK}?${query}`) : show(400, words.tooLate())
  }

  async #back(host: string, home: string, query: URLSearchParams, cookies: string | undefined, show: (status: number, text: words.Words) => Said): Promise<Said> {
    const state = await this.#seal.open('state', home, query.get('state') ?? undefined)
    if (!state || state.page !== host) return show(400, words.tooLate(`${this.#at(host)}/`))
    const wanted = `${this.#at(host)}${String(state.to)}`
    const start = await this.#seal.open('start', host, cookieOf(cookies, 'start')) as (Start & object) | undefined
    if (!start || start.id !== state.id) {
      // Two tabs at once: the other one was quicker, or it began later. This one simply opens its page, and asks again if it has to.
      if (start || await this.#seal.open('visit', host, cookieOf(cookies, 'visit'))) return go(wanted)
      return show(400, words.noCookie(wanted))
    }
    let person: Person
    try { person = await this.#signIn.who(`${this.#at(home)}/signed-in`, query, start) } catch (error) {
      this.#say(error instanceof NoAnswer ? 'error' : 'warn', 'nobody signed in', { page: host, why: (error as Error).message })
      if (error instanceof NoAnswer) return show(503, words.noSignIn(wanted))
      if (error instanceof NotSignedIn) return show(401, words.tooLate(wanted))
      throw error
    }
    this.#say('info', 'signed in', { who: person.name, page: host })
    const { name: sub, full, groups } = person
    return go(wanted, [cookie('visit', await this.#seal.close('visit', host, VISIT, { sub, full, groups }), VISIT), cookie('start', '', 0)])
  }
}
