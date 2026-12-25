// A look inside a running app, for one hour. It knows a few words, starts nothing, changes nothing, and ends by itself.
//   attach to it and type a word, or: node main.ts <word>
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { connections, endOf, environmentOf, files, health, memory, settings } from './look.ts'

const PROC = process.env.LOOK_AT ?? '/proc/1', FILE = process.env.LOOK_FILE        // both are for tests: in a cell nobody can give this program a setting
const WORDS: { [word: string]: [what: string, run: () => string[] | Promise<string[]>] } = {
  state: ['all of the following at once', async () => (await Promise.all(['health', 'memory', 'connections', 'files', 'settings'].map(async word => [`-- ${word}`, ...await show(word)]))).flat()],
  health: ['what the app says about itself', () => health(PROC)],
  memory: ['memory, threads, open files, and since when it runs', () => memory(PROC)],
  connections: ['where it listens, and whom it speaks to', () => connections(PROC)],
  files: ['what it wrote into /tmp: names and sizes', () => files(PROC)],
  settings: ['its settings. Everything that app.yaml does not call a setting is hidden', () => settings(PROC, FILE)],
  lines: ['where its lines are', () => ['The lines of an app are not in here. In your own window: pave app logs <app> --env <environment>']],
  end: ['ends this look now', () => { setTimeout(() => process.exit(0), 100); return ['This look is over.'] }],
}
async function show(word: string): Promise<string[]> {
  if (!Object.hasOwn(WORDS, word)) return [`There is no word ${word.slice(0, 40)}. These are all:`, ...Object.entries(WORDS).map(([name, [what]]) => `  ${name.padEnd(12)} ${what}`)]
  try { return await WORDS[word][1]() } catch (error) { return [`That can't be read: ${(error as Error).message}`] }
}
const say = (lines: string[]) => console.log(lines.join('\n'))

let sees = false
try { sees = PROC !== '/proc/1' || (process.pid !== 1 && environmentOf(PROC).length > 0) } catch { /* another user's program */ }
if (!sees) { say(['This look does not see the app. It has to share its programs (targetContainerName: main) and run as the same user.']); process.exit(1) }

const once = process.argv[2]
if (once) { say(await show(once)); process.exit(Object.hasOwn(WORDS, once) ? 0 : 3) }

const end = endOf(readFileSync('/proc/self/mountinfo', 'utf8'))
setTimeout(() => { say(['The time of this look is over.']); process.exit(0) }, Math.max(end - Date.now(), 0))
process.on('SIGTERM', () => process.exit(0))
say([`A look inside, until ${new Date(end).toISOString().slice(0, 16)}Z. It changes nothing. Whatever you type stands in the lines of the app.`, ...(await show('help')).slice(1)])
for await (const typed of createInterface({ input: process.stdin })) {
  const word = typed.trim().toLowerCase()
  if (word) say([`${new Date().toISOString()} asked for: ${word.slice(0, 40)}`, ...await show(word)])
}
