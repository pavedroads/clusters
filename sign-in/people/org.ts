// What the files of `company-org` on main say about people. No network in here, so every rule can be tested.
import { gunzipSync } from 'node:zlib'

export type Person = {
  name: string        // the name in the team file, or the name of a real account
  invented: boolean
  number?: string     // GitHub's number of a real account
  person: string      // who is behind it: two accounts of one person carry the same word
  plays: string[]     // checkout/leila-haddad
  groups: string[]
  away: boolean
  guest?: string      // the last day of somebody who only reads for a while
}
export type Said = { people: Map<string, Person>, accounts: number, waiting: string[], problems: string[] }

const ROLES = ['engineer', 'approver', 'product', 'platform', 'security']
const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/
const GUEST_DAYS = 30

export function headOf(refs: string): string {
  const hit = /([0-9a-f]{40}) refs\/heads\/main\n/.exec(refs)
  if (!hit) throw new Error('company-org has no main, or the answer does not come from Git')
  return hit[1]
}

export function untar(packed: Uint8Array): Map<string, string> {
  const all = gunzipSync(packed, { maxOutputLength: 64 * 1024 * 1024 })
  const word = (from: number, length: number) => all.toString('utf8', from, from + length).split('\0')[0]
  const files = new Map<string, string>()
  for (let at = 0; at + 512 <= all.length && all[at] !== 0;) {
    const size = parseInt(word(at + 124, 12).trim() || '0', 8)
    const kind = String.fromCharCode(all[at + 156] || 48)
    const path = [word(at + 345, 155), word(at, 100)].filter(Boolean).join('/')
    if (kind === '0') files.set(path.replace(/^[^/]+\//, ''), all.toString('utf8', at + 512, at + 512 + size))
    at += 512 + Math.ceil(size / 512) * 512
  }
  return files
}

const dayOf = (day: unknown) => String(day instanceof Date ? day.toISOString() : day).slice(0, 10)
/** A number and no team: this opens the sign-in, and nothing of a team. */
export const onlyANumber = (p: Person) => !p.away && !p.guest && p.groups.every(g => g === 'everyone' || g.startsWith('me-'))

export function whatOrgSays(files: Map<string, string>, parse: (text: string) => any, now = new Date()): Said {
  const today = now.toISOString().slice(0, 10)
  /** A list that nobody can read stops everything: half of what `company-org` says is worse than what it said before. */
  const readable = <T>(name: string, work: () => T): T => { try { return work() } catch (error) { throw new Error(`${name} in company-org can't be read, so nobody's account changes until it can: ${(error as Error).message.split('\n')[0]}`) } }
  const list = (name: string): [string, any][] => readable(name, () => Object.entries(parse(files.get(name) ?? '{}') ?? {}))
  const said: Said = { people: new Map(), accounts: 0, waiting: [], problems: [] }
  if (!files.has('accounts.yaml')) throw new Error('company-org has no accounts.yaml')

  const accounts = new Map<string, { number: string, person: string }>()
  for (const [login, line] of list('accounts.yaml')) {
    const name = login.toLowerCase()
    const value = typeof line === 'object' && line ? line : { number: line }
    if (!NAME.test(name) || !/^[1-9][0-9]*$/.test(String(value.number))) said.problems.push(`accounts.yaml: ${name} has no number`)
    else accounts.set(name, { number: String(value.number), person: String(value.person ?? name).toLowerCase() })
  }
  said.accounts = accounts.size
  const numbers = [...accounts.values()].map(a => a.number)
  if (new Set(numbers).size !== numbers.length) throw new Error('accounts.yaml: one number stands beside two names')

  const oncall = readable('rota.yaml', () => onCall(files.get('rota.yaml'), parse, now))

  const give = (name: string, invented: boolean, groups: string[], away: boolean, plays?: string) => {
    const account = invented ? undefined : accounts.get(name)
    if (!invented && !account) return void said.problems.push(`${name} has no number in accounts.yaml, so they can't sign in`)
    const had = said.people.get(name)
    if (had && had.invented !== invented) return void said.problems.push(`${name} is an invented person and a real account at once`)
    const p = had ?? { name, invented, number: account?.number, person: account?.person ?? name, plays: [], groups: [], away: true }
    if (!away) p.groups = [...new Set([...p.groups, `me-${name}`, ...groups])].sort()
    if (plays) p.plays = [...p.plays, plays].sort()
    p.away = p.away && away
    said.people.set(name, p)
  }

  const invented = new Set<string>()
  for (const [path, text] of files) {
    const file = /^teams\/([a-z0-9-]+)\.yaml$/.exec(path)
    if (!file) continue
    let team: any
    try { team = parse(text) } catch { team = undefined }
    if (!team?.members || team.name !== file[1] || !Object.keys(team.members).length) {
      said.waiting.push(file[1])
      said.problems.push(`${path} can't be read or is empty, so this team stays as it is`)
      continue
    }
    if (team.invented === true) invented.add(team.name)
    for (const [key, line] of Object.entries<any>(team.members)) {
      const name = key.toLowerCase()
      const { role, away, playedBy } = typeof line === 'string' ? { role: line } as any : line ?? {}
      if (!NAME.test(name) || !ROLES.includes(role)) { said.problems.push(`${path}: ${name}: ${role} does not exist`); continue }
      const isAway = away !== undefined && dayOf(away) > today
      const groups = ['everyone', team.name, `${team.name}-${role}`, ...(oncall === name ? ['on-call'] : [])]
      give(name, team.invented === true, groups, isAway)
      if (playedBy && team.invented === true) give(String(playedBy).toLowerCase(), false, groups, isAway, `${team.name}/${name}`)
    }
  }

  // The few accounts behind the strong doors. An owner on GitHub is a real person of Platform and of Security, as long as these teams are invented.
  for (const [door, sides] of list('strong-accounts.yaml')) for (const side of new Set(Object.values(sides ?? {}).map(s => String(s).toLowerCase()))) {
    if (side === 'no second person') continue
    if (!accounts.has(side)) said.problems.push(`strong-accounts.yaml: ${side} has the door ${door}, but no number in accounts.yaml`)
    else if (door === 'github') for (const team of ['platform', 'security']) if (invented.has(team)) give(side, false, ['everyone', team, `${team}-${team}`], false)
  }

  // A guest reads until the last day, and belongs to no team.
  const guests = new Set<string>()
  for (const [login, line] of list('guests.yaml')) {
    const name = login.toLowerCase(), until = dayOf(line?.until), days = (Date.parse(until) - Date.parse(today)) / 86_400_000
    guests.add(name)
    if (said.people.has(name)) said.problems.push(`guests.yaml: ${name} stands in a team too, and that counts`)
    else if (!(days <= GUEST_DAYS)) said.problems.push(`guests.yaml: ${name} needs a last day, at most ${GUEST_DAYS} days away`)
    else if (days >= 0) {
      give(name, false, ['guests'], false)
      if (said.people.has(name)) said.people.get(name)!.guest = until
    }
  }

  // Who has a number and no team comes in too, to ask for one.
  for (const name of accounts.keys()) if (!said.people.has(name) && !guests.has(name)) give(name, false, ['everyone'], false)
  return said
}

// rota.yaml is a plain list: the Monday of a week, and who is on call from then on.
export function onCall(text: string | undefined, parse: (text: string) => any, now: Date): string | undefined {
  if (!text) return undefined
  const day = now.toISOString().slice(0, 10)
  const weeks = Object.entries<any>(parse(text) ?? {}).map(([from, who]) => [String(from).slice(0, 10), who] as const)
  const running = weeks.filter(([from]) => from <= day).sort(([a], [b]) => a < b ? 1 : -1)[0]
  const who = running?.[1]
  return who === undefined ? undefined : String(typeof who === 'object' ? who.first : who).toLowerCase()
}

// Three people at once, half of a team, or an empty list: that is more often a mistake than a wish.
export function tooMany(before: Map<string, string[]>, after: Map<string, string[]>): string[] {
  const teams = (groups: string[] = []) => {
    const all = groups.filter(g => !g.startsWith('me-') && !['everyone', 'on-call'].includes(g) && !ROLES.some(r => g.endsWith(`-${r}`)))
    return all.length || !groups.includes('everyone') ? all : ['no team']
  }
  const going = new Set<string>()
  const size = new Map<string, number>(), leaving = new Map<string, number>()
  for (const [name, groups] of before) for (const team of teams(groups)) {
    size.set(team, (size.get(team) ?? 0) + 1)
    if (teams(after.get(name)).includes(team) || (team === 'no team' && after.has(name))) continue
    going.add(name)
    leaving.set(team, (leaving.get(team) ?? 0) + 1)
  }
  const half = [...leaving].some(([team, n]) => n >= 2 && n * 2 >= size.get(team)!)
  return going.size >= 3 || half || (before.size > 0 && after.size === 0) ? [...going].sort() : []
}
