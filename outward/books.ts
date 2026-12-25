// What the pretend partners remember: the money, their answers, and the replies they still owe. One line for each call, in a file, so a restart changes nothing.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Answer } from './pretend.ts'

export type Reply = { url: string, body: string, signature: string, at: number }
export type Line = { key?: string, said?: string, answer?: Answer, place?: string, pence?: number, reply?: Reply, replied?: true }
const KEEP = 10_000

export class Books {
  readonly sums = new Map<string, number>()             // environment, and what lies at the bank there, in pence
  readonly answers = new Map<string, Line>()            // the newest ones, and each that sent money away
  readonly owed = new Map<string, Reply>()
  readonly #file: string
  #lines = 0

  constructor(file: string) {
    this.#file = file
    for (const line of existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []) try { this.#take(JSON.parse(line)) } catch { /* the end of the file, or a line that was cut off */ }
    this.#shorten()
  }

  write(line: Line) {
    appendFileSync(this.#file, `${JSON.stringify(line)}\n`)
    this.#take(line)
    if (++this.#lines > 2 * KEEP) this.#shorten()
  }

  #take({ key = '', said, answer, place, pence, reply, replied }: Line) {
    if (place && pence) this.sums.set(place, (this.sums.get(place) ?? 0) + pence)
    if (answer) this.answers.set(key, { said, answer, pence })
    // A payout file or a refund that comes once more after a flood of card payments must not be paid twice, so those are never forgotten.
    if (this.answers.size > KEEP) for (const [old, { pence = 0 }] of this.answers) if (pence >= 0) { this.answers.delete(old); break }
    if (reply) this.owed.set(key, reply)
    if (replied) this.owed.delete(key)
  }

  #shorten() {
    const lines: Line[] = [...[...this.sums].map(([place, pence]) => ({ place, pence })), ...[...this.answers].map(([key, line]) => ({ key, ...line })), ...[...this.owed].map(([key, reply]) => ({ key, reply }))]
    writeFileSync(`${this.#file}.new`, lines.map(line => `${JSON.stringify(line)}\n`).join(''))
    renameSync(`${this.#file}.new`, this.#file)
    this.#lines = lines.length
  }
}
