// Did somebody agree to exactly this look? Only the permit answers that, never Pave, which carried it.
import { verify } from 'node:crypto'

/** The sentence goes into the run record, so it is written for a person. */
export class Refused extends Error {}

export type Look = { record: string, app: string, environment: string, component: string, person: string, permit: unknown, words: { number: number, word: string }[] }
export type Rules = { tool: string, environments: string[], permitKey: string }

const PERMIT = 'https://pavedroads.dev/evidence/permit/v1', IN_TOTO = 'application/vnd.in-toto+json', HOUR = 60 * 60_000

/** What is really signed: the type and the text, each with its length. The same as in statement.ts of security-guardrails. */
const signed = (type: string, text: Buffer) => Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(type)} ${type} ${text.length} `), text])

/** The statement inside a bundle, when our key service signed it. Everything else is undefined. */
function statement(permit: unknown, publicKey: string): any {
  try {
    const { payload, payloadType, signatures } = (permit as any).dsseEnvelope, text = Buffer.from(payload, 'base64')
    if (payloadType !== IN_TOTO || !verify('sha256', signed(payloadType, text), publicKey, Buffer.from(signatures[0].sig, 'base64'))) return undefined
    const said = JSON.parse(text.toString())
    return said.predicateType === PERMIT ? said : undefined
  } catch { return undefined }
}

/** The end of this look in whole seconds, from its permit. The last check of the cluster asks the same questions again. */
export function agreed(look: Look, { tool, environments, permitKey }: Rules, now = Date.now()): number {
  const again = `Ask once more: pave access request ${look.app} --env ${look.environment}`, no = (why: string): never => { throw new Refused(`${why} ${again}`) }
  if (!environments.includes(look.environment)) no(`${look.environment} is not in this cluster.`)
  if (!look.permit) no('Nobody agreed to this look.')
  const said = statement(look.permit, permitKey)
  if (!said) no('The approval machine did not sign this yes, so it does not count. Security looks into it.')
  const { app, environment, person, approvedBy, record, image, timestamp, end } = said.predicate, digest = tool.split('@')[1]
  if (image !== digest || `sha256:${said.subject?.[0]?.digest?.sha256}` !== digest) no('This yes was not given for our tool.')
  if (app !== look.app || environment !== look.environment || person !== look.person || record !== look.record) no('This yes was given for another look.')
  if (!approvedBy || (environment === 'production' && approvedBy === person)) no('Nobody else agreed to this look.')
  // `!(a < b)` also refuses a time that nobody can read.
  if (!(Date.parse(end) - Date.parse(timestamp) <= HOUR) || !(Date.parse(timestamp) <= now + 60_000)) no('A look ends after an hour at most.')
  if (!(now < Date.parse(end))) no('The time of this yes is over.')
  return Math.floor(Date.parse(end) / 1000)
}
