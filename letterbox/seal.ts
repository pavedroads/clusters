// Seals a secret value on somebody's laptop, so that only the letterbox of one environment can open it.
// The command `pave` has a copy of this file. Change it here only: both sides have to do the same.
//
// How: X25519 between a fresh key and the public key of the letterbox. HKDF-SHA-256 makes the key for AES-256-GCM from it,
// its salt is the fresh public key and then the letterbox's one, its info is empty. The place is the additional data of AES-256-GCM.
// What travels is base64url of: fresh public key (32 bytes), iv (12), text, tag (16).
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from 'node:crypto'

export type Place = { environment: string, app: string, component: string, name: string }

/** staging/refunds/sender/CARD_PROCESSOR_KEY. A value sealed for one place opens for no other. */
export const placeOf = (p: Place) => `${p.environment}/${p.app}/${p.component}/${p.name}`

/** What the permit names: SHA-256 over the sealed text, exactly as it travels. */
export const digestOf = (sealed: string) => `sha256:${createHash('sha256').update(sealed).digest('hex')}`

const raw = (key: KeyObject) => Buffer.from(key.export({ format: 'jwk' }).x!, 'base64url')
const keyFrom = (own: KeyObject, other: KeyObject, salt: Buffer) => Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: own, publicKey: other }), salt, '', 32))

/** publicKey: the text of letterbox/keys/letters-<environment>.pub */
export function seal(value: string, publicKey: string, place: Place): string {
  const to = createPublicKey(publicKey), fresh = generateKeyPairSync('x25519'), iv = randomBytes(12), first = raw(fresh.publicKey)
  const lock = createCipheriv('aes-256-gcm', keyFrom(fresh.privateKey, to, Buffer.concat([first, raw(to)])), iv)
  lock.setAAD(Buffer.from(placeOf(place)))
  const text = Buffer.concat([lock.update(value, 'utf8'), lock.final()])
  return Buffer.concat([first, iv, text, lock.getAuthTag()]).toString('base64url')
}

/** Throws when the value was sealed for another place, with another key, or was changed on its way. */
export function open(sealed: string, privateKey: string, place: Place): string {
  const all = Buffer.from(sealed, 'base64url')
  if (all.length < 32 + 12 + 16) throw new Error('too short to be a sealed value')
  const own = createPrivateKey(privateKey), first = all.subarray(0, 32)
  const from = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: first.toString('base64url') } })
  const lock = createDecipheriv('aes-256-gcm', keyFrom(own, from, Buffer.concat([first, raw(createPublicKey(own))])), all.subarray(32, 44), { authTagLength: 16 })
  lock.setAAD(Buffer.from(placeOf(place)))
  lock.setAuthTag(all.subarray(-16))
  return Buffer.concat([lock.update(all.subarray(44, -16)), lock.final()]).toString('utf8')
}
