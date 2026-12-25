// Our firm is invented, and so are its partners. This plays them: what a card processor, a bank and an identity check would answer.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { Books, Line } from './books.ts'
import type { Caller, Partner } from './partners.ts'

export type Asked = { method: string, path: string, said: any, key: string, pass: string }
export type Answer = { status: number, body: { [word: string]: unknown }, after?: number }        // after: a slow card, in milliseconds
type Part = { answer: Answer, pence?: number, reply?: { state: string, reference: unknown } }

const no = (status: number, message: string) => Object.assign(new Error(message), { status })
const REPLY_AFTER = Number(process.env.REPLY_AFTER_MS ?? 5_000)
const pence = (amount: unknown) => { if (!Number.isSafeInteger(amount) || (amount as number) < 1) throw no(400, 'amount is a whole number of pence, such as 1250.'); return amount as number }

const PARTS: { [partner: string]: { [call: string]: (said: any, balance: number) => Part } } = {
  'card-processor': {
    'POST /charges': ({ amount, token }) => {
      const taken = !String(token).startsWith('tok_declined_')
      return { answer: { status: 201, body: { charge: `ch_${randomBytes(8).toString('hex')}`, state: taken ? 'taken' : 'declined' }, ...(String(token).startsWith('tok_slow_') ? { after: 2_000 } : {}) }, pence: pence(amount) * Number(taken) }
    },
    'POST /refunds': ({ amount, token, reference }) => {
      if (!/^ch_/.test(token)) throw no(400, 'token is the charge that you want to give back, such as ch_0123456789abcdef.')
      const paid = pence(amount) % 100 !== 13
      return { answer: { status: 202, body: { state: 'pending' } }, pence: -amount * Number(paid), reply: { reference, state: paid ? 'paid' : 'failed' } }
    },
  },
  bank: {
    'POST /payout-files': ({ payouts }) => {
      if (!Array.isArray(payouts)) throw no(400, 'payouts is a list: business-name, account and amount for each.')
      return { answer: { status: 202, body: { taken: payouts.length } }, pence: -payouts.reduce((sum, one) => sum + pence(one?.amount), 0) }
    },
    'GET /balance': (_, balance) => ({ answer: { status: 200, body: { balance, currency: 'GBP', at: new Date().toISOString() } } }),
  },
  'identity-check': {
    'POST /checks': said => ({ answer: { status: 200, body: { state: /9$/.test(said['company-number']) ? 'not-found' : 'real' } } }),
  },
}

/** Answers, and writes down what has to outlive a restart. The same Idempotency-Key gives the same answer, and no money moves twice. */
export function answerAs(partner: Partner, caller: Caller, asked: Asked, books: Books): Answer {
  const call = `${asked.method} ${asked.path}`, part = PARTS[partner.name]?.[call]
  if (!part) throw no(404, `${partner.name} knows ${Object.keys(PARTS[partner.name] ?? {}).join(', ') || 'no call yet: its part belongs into outward/pretend.ts'}.`)
  if (asked.pass.length < 16) throw no(401, `${partner.name} does not know this key. Send Authorization: Bearer <key>, with at least 16 letters.`)
  const place = caller.environment
  if (asked.method === 'GET') return part(asked.said, books.sums.get(place) ?? 0).answer
  if (!asked.key) throw no(400, 'Send an Idempotency-Key. Without one, a second try would pay twice.')
  const key = [partner.name, caller.app, place, asked.key].join('/'), said = createHash('sha256').update(call + JSON.stringify(asked.said)).digest('hex'), before = books.answers.get(key)
  if (before) {
    if (before.said !== said) throw no(409, 'This Idempotency-Key belongs to another call.')
    const { reply } = part(asked.said, 0)          // whoever asks again has not heard it
    if (reply && partner.calls.includes(caller.app) && !books.owed.has(key)) books.write({ key, reply: replyOf(partner, caller, reply, asked.pass) })
    return { ...before.answer!, status: before.answer!.status === 201 ? 200 : before.answer!.status }
  }
  const { answer, pence: moved, reply } = part(asked.said, 0), line: Line = { key, said, answer, place, pence: moved }
  if (reply && partner.calls.includes(caller.app)) line.reply = replyOf(partner, caller, reply, asked.pass)
  books.write(line)
  return answer
}

/** Signed at once, for the moment when it goes out: so the key of the app is never written down. */
export function replyOf(partner: Partner, caller: Caller, reply: object, pass: string, at = Date.now() + REPLY_AFTER) {
  const body = JSON.stringify(reply), t = Math.floor(at / 1000)
  return { at, body, url: `http://${caller.app}.${caller.environment}.pavedroads.localhost:7080/callbacks/${partner.name}`, signature: `t=${t},v1=${createHmac('sha256', pass).update(`${t}.${body}`).digest('hex')}` }
}
