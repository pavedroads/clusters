// One round: fetch the letters for this environment from Pave, open each, put it on the shelf, and tell Pave.
import { agreed, Refused, type Letter } from './agreed.ts'
import { digestOf, open, type Place } from './seal.ts'

export type Settings = {
  environment: string
  pave: string                          // http://api.pavedroads.localhost:7080
  shelves: string                       // http://openbao.openbao.svc.cluster.local:8200
  passFor: (whom: 'pave' | 'shelves') => string      // the pod's own short pass. No password anywhere
  key: string                           // the private half, PEM. It never leaves this cluster
  permitKey?: string                    // the public half of the key for permits, PEM. Only production asks for permits
  since?: Date                          // when the program started
  say: (level: 'info' | 'warn' | 'error', text: string) => void
}

const WORD = /^[a-z][a-z0-9-]{0,62}$/, NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

async function ask(url: string, init: RequestInit): Promise<Response> {
  const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }).catch(error => { throw new Error(`${new URL(url).host} does not answer: ${error.cause?.code ?? error.message}`) })
  if (!answer.ok && answer.status !== 404) throw new Error(`${new URL(url).host} answered ${answer.status} to ${init.method ?? 'GET'} ${new URL(url).pathname}`)
  return answer
}

/** Puts one value beside the others of its component. Nobody can read a shelf with this pass, only write. */
async function shelve(s: Settings, place: Place, value: string): Promise<void> {
  const signIn = await ask(`${s.shelves}/v1/auth/kubernetes/login`, { method: 'POST', body: JSON.stringify({ role: `write-${s.environment}`, jwt: s.passFor('shelves') }) })
  const pass = (await signIn.json() as any).auth.client_token
  const at = `${s.shelves}/v1/${s.environment}/data/${place.app}/${place.component}`, data = { [place.name]: value }
  const added = await ask(at, { method: 'PATCH', headers: { 'x-vault-token': pass, 'content-type': 'application/merge-patch+json' }, body: JSON.stringify({ data }) })
  if (added.status !== 404) return
  // The first value of this component. `cas: 0` means: only if there is still nothing.
  const first = await ask(at, { method: 'POST', headers: { 'x-vault-token': pass }, body: JSON.stringify({ data, options: { cas: 0 } }) })
  if (!first.ok) throw new Error(`the shelf ${s.environment} is not there`)
}

/** Opens one letter and puts it away. A `Refused` is for the person, any other error is ours and the letter waits. */
async function take(s: Settings, letter: Letter): Promise<void> {
  const place: Place = { environment: s.environment, app: letter.app, component: letter.component, name: letter.name }
  // These words become a path, and `platform` is our own shelf.
  if (!WORD.test(place.app) || !WORD.test(place.component) || !NAME.test(place.name) || place.app === 'platform') throw new Refused('This is no secret of an app, so there is no shelf for it.')
  if (s.environment === 'production') agreed(letter, place, s.permitKey ?? '', new Date(), s.since)
  let value: string
  try { value = open(letter.sealed, s.key, place) } catch { throw new Refused(`This value was sealed for another place or with an old key. Bring your command up to date, then: pave secret set ${place.app}/${place.name} --env ${place.environment}`) }
  await shelve(s, place, value)
}

/** Opens a letter once and remembers the answer. A letter that comes again, because Pave did not hear us, only gets that answer again. */
async function answerTo(s: Settings, letter: Letter, told: Map<string, object>): Promise<object | undefined> {
  const id = mark(letter), what = `${letter.record}: ${letter.name} of ${letter.app}/${letter.component} in ${s.environment}`
  if (told.has(id)) return told.get(id)
  try {
    await take(s, letter)
    told.set(id, { done: true })
    s.say('info', `${what} is on its shelf`)
  } catch (error) {
    if (!(error instanceof Refused)) return void s.say('error', `${what} waits: ${(error as Error).message}`)
    told.set(id, { refused: error.message })
    s.say('warn', `${what} was refused: ${error.message}`)
  }
  return told.get(id)
}

export async function round(s: Settings, told: Map<string, object>): Promise<void> {
  const headers = { authorization: `Bearer ${s.passFor('pave')}` }
  const answer = await ask(`${s.pave}/v1/letters`, { headers })
  if (!answer.ok) throw new Error('Pave has no letters here yet')
  const letters = await answer.json() as Letter[]
  for (const old of told.keys()) if (!letters.some(l => mark(l) === old)) told.delete(old)
  for (const letter of letters) {
    const said = await answerTo(s, letter, told)
    if (!said) continue
    await ask(`${s.pave}/v1/letters/${encodeURIComponent(letter.record)}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': mark(letter) }, body: JSON.stringify(said) })
      .catch(error => s.say('error', `${letter.record}: ${error.message}`))
  }
}

const mark = (letter: Letter) => `${letter.record}-${digestOf(String(letter.sealed)).slice(7, 19)}`
