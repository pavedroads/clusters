// Is this a fresh touch of a key that we know, for exactly this act? WebAuthn, checked with Node's own crypto.
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'

export class Refused extends Error {}
export type Act = { do: 'back' | 'stop', app: string }
/** Name of a person, and their keys: the public half as the browser gives it (SPKI, base64). */
export type Keys = { [person: string]: { id: string, key: string }[] }
export type Touch = { id: string, clientDataJSON: string, authenticatorData: string, signature: string }

const MINUTES = 2, PERSON_THERE = 1, PERSON_CHECKED = 4
const bytes = (text: unknown) => Buffer.from(String(text), 'base64url')

export class Touches {
  readonly #asked = new Map<string, Act & { until: number }>()
  readonly #address: URL
  readonly #now: () => number
  constructor(address: string, now = Date.now) { this.#address = new URL(address); this.#now = now }

  /** The question that the key signs. It stands for one act, once, for two minutes. */
  ask(act: Act): string {
    for (const [challenge, { until }] of this.#asked) if (until < this.#now() || this.#asked.size > 1000) this.#asked.delete(challenge)
    const challenge = createHash('sha256').update(randomBytes(32)).update(JSON.stringify(act)).digest('base64url')
    this.#asked.set(challenge, { ...act, until: this.#now() + MINUTES * 60_000 })
    return challenge
  }

  /** Who touched, and for what. Whatever does not fit ends here. */
  check(touch: Touch, keys: Keys): { person: string, act: Act } {
    const person = Object.keys(keys).find(name => keys[name].some(k => k.id === touch.id))
    if (!person) throw new Refused('This key is not on the list. Security can say why.')
    let said: any
    try { said = JSON.parse(bytes(touch.clientDataJSON).toString()) } catch { throw new Refused('That was no answer of a key.') }
    const asked = this.#asked.get(said?.challenge)
    this.#asked.delete(said?.challenge)                  // a question is answered once, well or badly
    if (!asked || asked.until < this.#now()) throw new Refused(`This was answered already, or ${MINUTES} minutes are over. Nothing happened. Press the button again.`)
    const data = bytes(touch.authenticatorData), key = createPublicKey({ key: Buffer.from(keys[person].find(k => k.id === touch.id)!.key, 'base64'), format: 'der', type: 'spki' })
    const signed = Buffer.concat([data, createHash('sha256').update(bytes(touch.clientDataJSON)).digest()])
    const fits = said.type === 'webauthn.get' && said.origin === this.#address.origin && said.crossOrigin !== true
      && data.length >= 37 && data.subarray(0, 32).equals(createHash('sha256').update(this.#address.hostname).digest())
      && (data[32] & PERSON_THERE) !== 0 && (data[32] & PERSON_CHECKED) !== 0
      && verify(key.asymmetricKeyType === 'ed25519' ? null : 'sha256', signed, key, bytes(touch.signature))
    if (!fits) throw new Refused('The touch did not fit. Nothing happened.')
    return { person, act: { do: asked.do, app: asked.app } }
  }
}
