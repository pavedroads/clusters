// The files of security-guardrails/partners, and the one question to them: may this app send this to that partner?
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'

export type Partner = {
  name: string
  addresses: Record<string, string[]>                 // an environment without one keeps the way closed
  openTo: Record<string, { sends: string[] }>         // app, and what may leave us
  calls: string[]                                     // apps that the partner answers later, with a signed reply
}
/** Who is calling, as the cluster knows it. Never what a caller says about itself. */
export type Caller = { app: string, component: string, environment: string }

/** Each partner has a port of its own, so that a wall can open one partner and not all. The cell maker of `platform-pave` counts the same way. */
export const partnerPort = (name: string) => 20000 + parseInt(createHash('sha256').update(name).digest('hex').slice(0, 6), 16) % 10000

/** One file for each partner. A file that can't be read holds up only its own partner: `before` stays as it was. */
export function read(folder: string, before = new Map<string, Partner>(), trouble: (text: string) => void = () => {}): Map<string, Partner> {
  const all = new Map<string, Partner>()
  for (const file of readdirSync(folder).filter(f => f.endsWith('.yaml')).sort()) {
    const name = file.slice(0, -5)
    try {
      const said = parse(readFileSync(`${folder}/${file}`, 'utf8'))
      if (said?.kind !== 'Partner' || said.name !== name || typeof (said.addresses ?? {}) !== 'object') throw new Error('this is no partner file')
      const openTo = Object.fromEntries(Object.entries<any>(said.openTo ?? {}).map(([app, line]) => {
        if (!Array.isArray(line?.sends)) throw new Error(`it does not say what ${app} may send`)
        return [app, { sends: line.sends.map(String) }]
      }))
      all.set(name, { name, addresses: said.addresses ?? {}, openTo, calls: (said.calls ?? []).map(String) })
    } catch (error) {
      trouble(`partners/${file} can't be read, so ${name} stays as it was: ${(error as Error).message.split('\n')[0]}`)
      if (before.has(name)) all.set(name, before.get(name)!)
    }
  }
  return all
}

const FREE = ['reference', 'currency', 'day', 'payouts']       // words that say nothing about a person
const things = (value: unknown) => value !== null && typeof value === 'object'
/** Every word in what an app sends, however deep it lies. A value without a word is never fine. */
export const words = (said: unknown): string[] => !things(said) ? [] : [...new Set(Object.entries(said as object).flatMap(([word, value]) =>
  !Array.isArray(said) ? [word, ...words(value)] : things(value) ? words(value) : ['a value without a word']))]

const plain = (word: string) => word.toLowerCase().replace(/[-_]/g, '')       // company-number, company_number and companyNumber are one word

const ask = (partner: Partner, caller: Caller) => `Ask Security: pave partner request ${partner.name} --app ${caller.app}`

/** Nothing when this app reaches this partner. Otherwise the sentence for whoever wrote the app. */
export function mayCall(partner: Partner, caller: Caller | undefined): string | undefined {
  if (!caller) return `Only an app of ours reaches ${partner.name}, and this caller is none.`
  if (!Object.hasOwn(partner.openTo, caller.app)) return `${partner.name} is not open to ${caller.app}. ${ask(partner, caller)}`
  if (!partner.addresses[caller.environment]?.length) return `${partner.name} has no address for ${caller.environment}, so nothing leaves from there. Security can add one: security-guardrails/partners/${partner.name}.yaml`
}

/** Nothing when these words may leave us. */
export function tooMuch(partner: Partner, caller: Caller, fields: string[]): string | undefined {
  const { sends } = partner.openTo[caller.app], more = fields.filter(f => ![...sends, ...FREE].some(s => plain(s) === plain(f)))
  if (more.length) return `${caller.app} may send ${sends.join(', ')} to ${partner.name}, but not ${more.join(', ')}. ${ask(partner, caller)}`
}
