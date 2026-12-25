// Did a second person say yes to exactly this value? Only the permit answers that, never Pave, which carried both.
import { verify } from 'node:crypto'
import { digestOf, type Place } from './seal.ts'

/** The sentence goes into the run record, so it is written for a person. */
export class Refused extends Error {}

export type Letter = { record: string, app: string, component: string, name: string, sealed: string, permit?: unknown }

const PERMIT = 'https://pavedroads.dev/evidence/permit/v1', IN_TOTO = 'application/vnd.in-toto+json', TEN_MINUTES = 10 * 60_000

/** What is really signed: the type and the text, each with its length. The same as in statement.ts of guardrails. */
const signed = (type: string, text: Buffer) => Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(type)} ${type} ${text.length} `), text])

/** The statement inside a bundle, when our key service signed it. Everything else is undefined. */
function statement(permit: unknown, publicKey: string): any {
  try {
    const { payload, payloadType, signatures } = (typeof permit === 'string' ? JSON.parse(permit) : permit as any).dsseEnvelope
    const text = Buffer.from(payload, 'base64')
    if (payloadType !== IN_TOTO || !verify('sha256', signed(payloadType, text), publicKey, Buffer.from(signatures[0].sig, 'base64'))) return undefined
    const said = JSON.parse(text.toString())
    return said.predicateType === PERMIT ? said : undefined
  } catch { return undefined }
}

export function agreed(letter: Letter, place: Place, publicKey: string, now = new Date()): void {
  const again = `Set it once more: pave secret set ${place.app}/${place.name} --env ${place.environment}`
  if (!letter.permit) throw new Refused(`Nobody agreed to this value for ${place.environment}. ${again}`)
  const said = statement(letter.permit, publicKey)
  if (!said) throw new Refused(`The approval machine did not sign this yes, so it does not count. Security looks into it. ${again}`)
  const { app, environment, secret, sealed, record, end, timestamp } = said.predicate
  if (app !== place.app || environment !== place.environment || secret !== `${place.component}/${place.name}` || record !== letter.record)
    throw new Refused(`This yes was given for another secret. ${again}`)
  if (sealed !== digestOf(letter.sealed)) throw new Refused(`This yes was given for another value. ${again}`)
  // `!(a < b)` also refuses a date that nobody can read.
  if (!(Date.parse(end) - Date.parse(timestamp) <= TEN_MINUTES) || !(now.getTime() < Date.parse(end))) throw new Refused(`The yes for this value has ended. ${again}`)
}
