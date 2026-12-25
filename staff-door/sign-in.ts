// Speaks with the company sign-in (Keycloak): where a person signs in, and who came back. Its tokens are read here once, and kept nowhere.
import { createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'

export type Person = { name: string, full: string, groups: string[] }
/** What one browser remembers of its own sign-in. A code that somebody else caught is worth nothing without it. */
export type Start = { id: string, verifier: string }

/** The sign-in is down. */
export class NoAnswer extends Error {}
/** It answered, and not with a person: the code was used, or is too old. */
export class NotSignedIn extends Error {}

const CLIENT = 'staff-door'
/** jose looked at the token and says no. Anything else means that it did not get the public keys. */
const isVerdict = (error: { code?: string }) => /^ERR_JW[ST]_|^ERR_JWKS_NO/.test(error.code ?? '')

export class SignIn {
  #issuer: string
  #keys: ReturnType<typeof createRemoteJWKSet>

  constructor(issuer: string) {
    this.#issuer = issuer
    this.#keys = createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`), { cacheMaxAge: 300_000, timeoutDuration: 5_000 })
  }

  /** Where the browser goes to sign in. `back` is the one address to which the sign-in sends an answer. */
  address(back: string, state: string, start: Start): string {
    return `${this.#issuer}/protocol/openid-connect/auth?${new URLSearchParams({
      client_id: CLIENT, response_type: 'code', scope: 'openid', redirect_uri: back, state, nonce: start.id,
      code_challenge: createHash('sha256').update(start.verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`
  }

  /** Where the browser goes to sign out everywhere. */
  out(back: string): string {
    return `${this.#issuer}/protocol/openid-connect/logout?${new URLSearchParams({ client_id: CLIENT, post_logout_redirect_uri: back })}`
  }

  async who(back: string, answer: URLSearchParams, start: Start): Promise<Person> {
    const code = answer.get('code')
    if (!code || answer.get('iss') !== this.#issuer) throw new NotSignedIn('no code, or from another sign-in')
    let token: string
    try {
      const said = await fetch(`${this.#issuer}/protocol/openid-connect/token`, {
        method: 'POST', signal: AbortSignal.timeout(5_000),
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: CLIENT, code, redirect_uri: back, code_verifier: start.verifier }),
      })
      if (said.status >= 500) throw new Error(`it answers ${said.status}`)
      if (!said.ok) throw new NotSignedIn(`the sign-in answers ${said.status}`)
      token = (await said.json() as { id_token: string }).id_token
    } catch (error) {
      throw error instanceof NotSignedIn ? error : new NoAnswer((error as Error).message)
    }
    const { payload } = await jwtVerify(token, this.#keys, { issuer: this.#issuer, audience: CLIENT, algorithms: ['RS256'], requiredClaims: ['exp', 'preferred_username'] })
      .catch(error => { throw isVerdict(error) ? new NotSignedIn(error.message) : new NoAnswer(error.message) })
    if (payload.nonce !== start.id) throw new NotSignedIn('the answer belongs to another sign-in')
    const name = String(payload.preferred_username), groups = Array.isArray(payload.groups) ? payload.groups.map(String) : []
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new NotSignedIn('this account has no name of ours')
    return { name, full: typeof payload.name === 'string' && payload.name ? payload.name : name, groups }
  }
}
