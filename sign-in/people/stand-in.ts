// Password and second factor of an invented person. Both are worked out from one seed, so one secret is kept and not thirty.
import { createHmac } from 'node:crypto'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32(bytes: Uint8Array): string {
  let bits = ''
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0')
  return (bits.match(/.{1,5}/g) ?? []).map(five => LETTERS[parseInt(five.padEnd(5, '0'), 2)]).join('')
}

export function standIn(seed: string, name: string) {
  const made = (what: string) => createHmac('sha256', seed).update(`${what}:${name}`).digest()
  return {
    password: made('password').toString('base64url'),
    secret: base32(made('second factor').subarray(0, 20)),
    mark: made('mark').toString('hex').slice(0, 12),
  }
}

export function codeAt(secret: string, seconds = Date.now() / 1000): string {
  let bits = ''
  for (const letter of secret) bits += LETTERS.indexOf(letter).toString(2).padStart(5, '0')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(eight => parseInt(eight, 2)))
  const step = Buffer.alloc(8)
  step.writeBigUInt64BE(BigInt(Math.floor(seconds / 30)))
  const hash = createHmac('sha1', key).update(step).digest()
  const at = hash[19] & 15
  return String((hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
