// Whatever this program gives to a browser is signed with a key that only its own cluster has. Nothing is kept here, so every copy knows everybody.
import { SignJWT, jwtVerify, type JWTPayload } from 'jose'

/** `start`: a sign-in that began in this browser. `state`: what comes back with the answer. `visit`: somebody is signed in. One never counts as another. */
export type Kind = 'start' | 'state' | 'visit'

export class Seal {
  #key: Uint8Array
  #now: () => number

  constructor(key: string, now: () => number = Date.now) {
    if (key.length < 32) throw new Error('The key for cookies is missing or too short.')
    this.#key = new TextEncoder().encode(key)
    this.#now = now
  }

  /** Good at one address only, and for some seconds. */
  close(kind: Kind, host: string, seconds: number, what: JWTPayload): Promise<string> {
    const now = Math.floor(this.#now() / 1000)
    return new SignJWT(what).setProtectedHeader({ alg: 'HS256', typ: kind }).setAudience(host).setIssuedAt(now).setExpirationTime(now + seconds).sign(this.#key)
  }

  /** Undefined: somebody else wrote it, or it is too old, of another kind, or for another address. */
  async open(kind: Kind, host: string, text: string | undefined): Promise<JWTPayload | undefined> {
    if (!text) return undefined
    try {
      return (await jwtVerify(text, this.#key, { typ: kind, audience: host, algorithms: ['HS256'], requiredClaims: ['exp', 'iat'], currentDate: new Date(this.#now()) })).payload
    } catch { return undefined }
  }
}
