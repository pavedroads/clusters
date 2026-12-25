// The door for looks in one cluster. It fetches from Pave who may look where, starts our tool beside the app, carries words in and lines out, and ends the look.
import { agreed, Refused, type Look, type Rules } from './agreed.ts'
import type { Cluster, Line, Pod } from './cluster.ts'

export type Settings = Rules & {
  pave: string                          // http://api.pavedroads.localhost:7080
  pass: () => string                    // the pod's own short pass. No password anywhere
  cluster: Cluster
  say: (level: 'info' | 'warn' | 'error', text: string) => void
  quiet?: number, silence?: number, start?: number        // milliseconds, shorter in a test
}
/** Why a look is over. Pave makes a sentence of it, so no text of an app ever gets into a record. */
type Over = 'time' | 'end' | 'gone' | 'silence'
type Place = { cell: string, pod: string, name: string, end: number }

const LINES = 400, LETTERS = 400
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

/** What goes to somebody's terminal is plain text: no code that moves its cursor or changes its title, and no sign that turns the direction of the words round. */
export const plain = (line: string): string => line.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, '').slice(0, LETTERS)

/** One look, from its permit to its end. */
class One {
  place?: Place
  line?: Line
  over?: Over
  busy = false
  answered = 0                           // the number of the last word that has its answer
  ends = false                           // the word `end` went in
  letters: object[] = []                 // what Pave has not heard yet
  #rest = ''; #lines: string[] = []; #last = 0

  heard = (text: string): void => {
    const parts = (this.#rest + text).split('\n')
    this.#rest = parts.pop()!.slice(0, 10_000); this.#last = Date.now()
    this.#lines.push(...parts); this.#lines.splice(0, this.#lines.length - LINES * 2)
  }
  /** Sends one word and waits for its lines. The tool writes an answer in one piece, so a short silence after it means that this was all. */
  async ask(word: string, quiet: number): Promise<string[]> {
    this.#lines = []; this.#rest = ''
    this.ends ||= word === 'end'
    this.line!.write(`${word}\n`)
    const at = () => this.#lines.findIndex(line => line.trimEnd().endsWith(`Z asked for: ${word}`)), late = Date.now() + 20_000
    while (Date.now() < late && this.line && !(at() >= 0 && this.#lines.length > at() + 1 && Date.now() - this.#last >= quiet)) await sleep(20)
    const said = at() < 0 ? [] : this.#lines.slice(at() + 1)
    return said.length ? said.slice(0, LINES).map(plain) : [this.ends ? 'This look is over.' : 'The tool gave no answer. Try the word once more.']
  }
}

export class Door {
  readonly #s: Settings
  readonly #looks = new Map<string, One>()
  #heard = Date.now()
  constructor(settings: Settings) { this.#s = settings }

  async #pave(method: string, path: string, body?: object): Promise<any> {
    const answer = await fetch(this.#s.pave + path, { method, signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${this.#s.pass()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
      .catch(error => { throw new Error(`Pave does not answer: ${error.cause?.code ?? error.message}`) })
    if (answer.status === 404 && method === 'POST') return undefined          // Pave knows nothing of this look any more
    if (!answer.ok) throw new Error(`Pave answered ${answer.status} to ${method} ${path.replace(/[^/]+$/, '…')}`)
    return answer.json()
  }

  /** Fetches the looks of this cluster and goes on with each. One slow look holds up no other. */
  async round(): Promise<void> {
    let looks: Look[]
    try { looks = await this.#pave('GET', '/v1/looks'); this.#heard = Date.now() } catch (error) {
      // What can't be written down doesn't happen: without Pave no look stays open.
      if (Date.now() - this.#heard > (this.#s.silence ?? 60_000)) for (const [record, one] of this.#looks) if (one.line && !one.over) { one.line.write('end\n'); one.over = 'silence'; one.letters.push({ over: 'silence' }); this.#s.say('warn', `${record} is over: Pave is silent`) }
      throw error
    }
    for (const [record, one] of this.#looks) if (!one.busy && !looks.some(look => look.record === record)) { this.#looks.delete(record); one.line?.write('end\n'); one.line?.close() }
    for (const look of looks) {
      const one = this.#looks.get(look.record) ?? new One()
      this.#looks.set(look.record, one)
      if (one.busy) continue
      one.busy = true
      void this.#go(look, one).catch(error => this.#s.say('error', `${look.record}: ${(error as Error).message}`)).finally(() => { one.busy = false })
    }
  }
  /** Every look that is under way has come to a rest. */
  async still(): Promise<void> { while ([...this.#looks.values()].some(one => one.busy)) await sleep(10) }

  async #go(look: Look, one: One): Promise<void> {
    const { say, quiet = 400 } = this.#s
    if (!one.place && !one.over && !one.letters.length) await this.#open(look, one)
    if (one.place && !one.over && !one.line) await this.#hang(look, one)
    for (const { number, word } of one.line ? look.words : []) {
      if (number <= one.answered || one.over || !one.line) continue
      const lines = await one.ask(word, quiet)
      one.answered = number; one.letters.push({ number, lines })
      say('info', `${look.record}: ${look.person} asked for ${word} in ${look.app} in ${look.environment}`)
      if (one.ends) { await sleep(300); if (!one.line) await this.#hang(look, one) }
    }
    while (one.letters.length) { await this.#pave('POST', `/v1/looks/${look.record}`, one.letters[0]); one.letters.shift() }
  }

  async #open(look: Look, one: One): Promise<void> {
    const { say } = this.#s
    try {
      const end = agreed(look, this.#s)
      one.place = await this.#start(look, end)
      one.letters.push({ open: true, until: new Date(end * 1000).toISOString() })
      say('info', `${look.record}: ${look.person} looks into ${look.app} in ${look.environment} until ${new Date(end * 1000).toISOString()}`)
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      one.over = 'gone'; one.letters.push({ refused: error.message.slice(0, 300) })
      say('warn', `${look.record}: ${error.message}`)
    }
  }

  /** Our tool beside one copy of the app, or the one that stands there already when this program starts again. */
  async #start(look: Look, end: number): Promise<Place> {
    const { cluster, tool, start = 60_000 } = this.#s, name = `look-${end}`, late = Date.now() + start
    const cell = await cluster.cell(look.app, look.environment), pods = cell ? await cluster.pods(cell, `${look.app}-${look.component}`) : []
    const had = pods.find(pod => pod.spec.ephemeralContainers?.some(one => one.name === name))
    const ready = pods.filter(pod => !pod.metadata.deletionTimestamp && pod.status?.conditions?.some(one => one.type === 'Ready' && one.status === 'True')).sort((a, b) => a.metadata.name < b.metadata.name ? -1 : 1)
    const pod = (had ?? ready[0])?.metadata.name
    if (!cell || !pod) throw new Refused(`No copy of ${look.app}/${look.component} runs in ${look.environment} right now, so there is nothing to look into.`)
    if (!had) await cluster.start(cell, pod, name, tool).catch(error => {
      // The last check says in its own words why, such as "SEC-01: nobody agreed to this look".
      if ([400, 403, 422].includes(error.status)) throw new Refused(`The last check of the cluster refused the tool. ${plain(/SEC-\d\d: [^\n]*/.exec(error.message)?.[0] ?? 'Platform sees why in the lines of look-door.')}`)
      throw error
    })
    for (;;) {
      const state = stateOf(await cluster.pod(cell, pod), name)
      if (state === 'runs') return { cell, pod, name, end }
      if (state === 'ended' && had) return { cell, pod, name, end }
      if (state === 'ended' || Date.now() > late) throw new Refused(`The tool did not start beside ${look.app}. Nothing was changed. Ask once more: pave access request ${look.app} --env ${look.environment}`)
      await sleep(200)
    }
  }

  /** The way into the tool. When it broke, a new one, for as long as the tool runs. */
  async #hang(look: Look, one: One): Promise<void> {
    const { cluster, say } = this.#s, { cell, pod, name, end } = one.place!, time = () => Date.now() >= end * 1000 - 1_000
    const state = async () => stateOf(await cluster.pod(cell, pod), name)
    if (!one.ends && !time() && await state() === 'runs') {
      one.line = await cluster.attach(cell, pod, name, one.heard, () => { one.line = undefined })
      return
    }
    // Kubernetes says a moment later that a program has ended.
    for (const late = Date.now() + 10_000; Date.now() < late && await state() !== 'ended';) await sleep(250)
    one.over = one.ends ? 'end' : time() ? 'time' : 'gone'
    one.letters.push({ over: one.over })
    say('info', `${look.record} is over: ${one.over}`)
  }
}

function stateOf(pod: Pod | undefined, name: string): 'runs' | 'ended' | 'waits' {
  const state = pod?.status?.ephemeralContainerStatuses?.find(one => one.name === name)?.state
  return !pod || state?.terminated ? 'ended' : state?.running ? 'runs' : 'waits'
}
