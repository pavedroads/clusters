// The few things we ask of Keycloak's admin interface. Signs in with the pod's own short pass, so there is no secret.
import { readFileSync } from 'node:fs'
import { onlyANumber, type Person } from './org.ts'
import { standIn } from './stand-in.ts'

export type Now = {
  id: string, name: string, enabled: boolean, number?: string
  groups: string[], mark?: string, putOut?: string
}

// Whoever was a guest does not become one of us because a line went away. It takes a team, a new line as a guest, or Security.
export const WAS_GUEST = 'was a guest'

const shown = (name: string) => {
  const [first, ...rest] = name.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1))
  return { firstName: first, lastName: rest.join(' ') }
}

/** Whoever Security put out stays out, whatever the line in `company-org` says. A guest whose time is over needs a team, or a new line as a guest. */
const comesIn = (p: Person, putOut?: string) => !p.away && (!putOut || (putOut === WAS_GUEST && !onlyANumber(p)))

// The whole account of one person, as Keycloak takes it.
export function account(p: Person, seed: string, putOut?: string) {
  const own = p.invented ? standIn(seed, p.name) : undefined
  return {
    username: p.name, enabled: comesIn(p, putOut), ...shown(p.name),
    attributes: { ...(own ? { mark: [own.mark] } : {}), ...(putOut ? { putOut: [putOut] } : {}) },
    groups: p.groups.map(g => `/${g}`),
    federatedIdentities: p.number ? [{ identityProvider: 'github', userId: p.number, userName: p.number }] : [],
    credentials: own ? [
      { type: 'password', value: own.password, temporary: false },
      {
        type: 'otp', userLabel: 'stand-in',
        secretData: JSON.stringify({ value: own.secret }),
        credentialData: JSON.stringify({ subType: 'totp', digits: 6, counter: 0, period: 30, algorithm: 'HmacSHA1', secretEncoding: 'BASE32' }),
      },
    ] : [],
  }
}

/** "fetch failed" helps nobody. This says who does not answer, and why. */
export const reach = (url: string, init: RequestInit) => fetch(url, init).catch(error => { throw new Error(`${new URL(url).host} does not answer: ${error.cause?.code ?? error.message}`) })

export class Keycloak {
  #realm: string
  #passFile: string
  #seed: string
  #pass = { value: '', until: 0 }
  #groups = new Map<string, string>()

  constructor(realm: string, passFile: string, seed: string) {
    this.#realm = realm
    this.#passFile = passFile
    this.#seed = seed
  }

  async #signIn(): Promise<string> {
    if (Date.now() < this.#pass.until) return this.#pass.value
    const answer = await reach(`${this.#realm}/protocol/openid-connect/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'people',
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: readFileSync(this.#passFile, 'utf8').trim(),
      }),
    })
    if (!answer.ok) throw new Error(`the sign-in refused the program people: ${answer.status} ${(await answer.text()).slice(0, 200)}`)
    const { access_token, expires_in } = await answer.json() as any
    this.#pass = { value: access_token, until: Date.now() + (expires_in - 30) * 1000 }
    return access_token
  }

  async #ask(method: string, path: string, body?: unknown): Promise<any> {
    const answer = await reach(this.#realm.replace('/realms/', '/admin/realms/') + path, {
      method,
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${await this.#signIn()}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (method === 'DELETE' && answer.status === 404) return undefined
    const text = await answer.text()
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text.slice(0, 200)}`)
    return text ? JSON.parse(text) : undefined
  }

  async everybody(): Promise<Map<string, Now>> {
    this.#groups = new Map((await this.#ask('GET', '/groups?max=2000')).map((g: any) => [g.name, g.id]))
    const all = new Map<string, Now>()
    for (let first = 0; ; first += 100) {
      const some = await this.#ask('GET', `/users?briefRepresentation=false&first=${first}&max=100`)
      for (const u of some) {
        if (u.username.startsWith('service-account-')) continue
        const [groups, links] = await Promise.all([this.#ask('GET', `/users/${u.id}/groups?max=500`), this.#ask('GET', `/users/${u.id}/federated-identity`)])
        all.set(u.username, {
          id: u.id, name: u.username, enabled: u.enabled,
          number: links.find((l: any) => l.identityProvider === 'github')?.userId,
          groups: groups.map((g: any) => g.name).sort(),
          mark: u.attributes?.mark?.[0], putOut: u.attributes?.putOut?.[0],
        })
      }
      if (some.length < 100) return all
    }
  }

  async #group(name: string): Promise<string> {
    if (!this.#groups.has(name)) {
      await this.#ask('POST', '/groups', { name })
      this.#groups = new Map((await this.#ask('GET', '/groups?max=2000')).map((g: any) => [g.name, g.id]))
    }
    return this.#groups.get(name)!
  }

  #said(name: string, enabled: boolean, mark?: string, putOut?: string) {
    return { username: name, enabled, ...shown(name), attributes: { ...(mark ? { mark: [mark] } : {}), ...(putOut ? { putOut: [putOut] } : {}) } }
  }

  async add(p: Person) {
    for (const g of p.groups) await this.#group(g)
    await this.#ask('POST', '/users', account(p, this.#seed))
  }

  // True when something was different.
  async mend(p: Person, now: Now): Promise<boolean> {
    if (p.invented && now.mark !== standIn(this.#seed, p.name).mark) {
      await this.#ask('DELETE', `/users/${now.id}`)
      await this.add(p)
      return true
    }
    let changed = false
    if (p.number !== now.number) {
      await this.forget(now)
      if (p.number) await this.#ask('POST', `/users/${now.id}/federated-identity/github`, { identityProvider: 'github', userId: p.number, userName: p.number })
      changed = true
    }
    const enabled = comesIn(p, now.putOut)
    if (enabled !== now.enabled) {
      await this.#ask('PUT', `/users/${now.id}`, this.#said(p.name, enabled, now.mark, now.putOut))
      changed = true
    }
    if (!enabled && now.enabled) await this.#ask('POST', `/users/${now.id}/logout`)
    for (const g of p.groups) if (!now.groups.includes(g)) { await this.#ask('PUT', `/users/${now.id}/groups/${await this.#group(g)}`); changed = true }
    for (const g of now.groups) if (!p.groups.includes(g)) { await this.#ask('DELETE', `/users/${now.id}/groups/${await this.#group(g)}`); changed = true }
    return changed
  }

  // Sessions first closed, then the link and the second factor. Whoever comes back registers a new one.
  async forget(now: Now) {
    await this.#ask('POST', `/users/${now.id}/logout`)
    if (now.number) await this.#ask('DELETE', `/users/${now.id}/federated-identity/github`)
    for (const c of await this.#ask('GET', `/users/${now.id}/credentials`)) if (c.type === 'webauthn') await this.#ask('DELETE', `/users/${now.id}/credentials/${c.id}`)
  }

  // The line is gone, or Security said "out" (then with a word that keeps the account shut).
  async out(now: Now, putOut?: string) {
    await this.#ask('PUT', `/users/${now.id}`, this.#said(now.name, false, now.mark, putOut ?? now.putOut))
    await this.forget(now)
    if (!putOut || putOut === WAS_GUEST) for (const g of now.groups) await this.#ask('DELETE', `/users/${now.id}/groups/${await this.#group(g)}`)
  }

  async letBackIn(now: Now) {
    await this.#ask('PUT', `/users/${now.id}`, this.#said(now.name, false, now.mark))
  }

  // Did somebody with this GitHub number sign in lately, and was refused for want of a line? That proves the account and opens nothing.
  async proved(number: string, days = 14): Promise<boolean> {
    const tries = await this.#ask('GET', `/events?type=IDENTITY_PROVIDER_FIRST_LOGIN_ERROR&dateFrom=${Date.now() - days * 86_400_000}&direction=desc&max=1000`)
    return tries.some((t: any) => t.error === 'access_denied' && t.details?.identity_provider === 'github' && t.details?.identity_provider_identity === number)
  }
}
