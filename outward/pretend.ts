// Our firm is invented, and so are its partners. This answers in their place, the same way for all of them, and says so in every answer.
//   POST /<anything>        201 {id, state: "accepted"}. The same Idempotency-Key gives the same id, so nothing is paid twice
//   GET  /<anything>/<id>   200 {id, state: "done"}
import { createHash, createHmac, randomUUID } from 'node:crypto'
import type { Caller, Partner } from './partners.ts'

export type Asked = { method: string, path: string, key?: string, pass?: string }
export type Answer = { status: number, body: { [word: string]: unknown } }

export function answerAs(partner: Partner, caller: Caller, asked: Asked): Answer {
  const about = { partner: partner.name, pretend: true }
  if (asked.method === 'POST') {
    const id = createHash('sha256').update([partner.name, caller.app, caller.environment, asked.key ?? randomUUID()].join('/')).digest('hex').slice(0, 16)
    return { status: 201, body: { id, state: 'accepted', ...about } }
  }
  const id = /^\/[^/]+\/([0-9a-f]{16})$/.exec(asked.path)?.[1]
  if (asked.method === 'GET' && id) return { status: 200, body: { id, state: 'done', ...about } }
  return { status: 404, body: { message: `${partner.name} knows POST /<what you want> and GET /<what you want>/<id>.`, ...about } }
}

/** Some partners answer later: they call the one address that the app opened to them, and sign with the key that the app showed. */
export function replyOf(partner: Partner, caller: Caller, asked: Asked, answer: Answer): { url: string, body: string, signature: string } | undefined {
  if (answer.status !== 201 || !asked.pass || !partner.calls.includes(caller.app)) return undefined
  const body = JSON.stringify({ id: answer.body.id, state: 'done', partner: partner.name, pretend: true })
  return {
    url: `http://${caller.app}.${caller.environment}.pavedroads.localhost:7080/callbacks/${partner.name}`, body,
    signature: `sha256=${createHmac('sha256', asked.pass).update(body).digest('hex')}`,
  }
}
