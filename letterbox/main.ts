// The letterbox of one environment. Every five seconds it asks Pave for sealed secrets, and puts them on the shelf of its own cluster.
import { readFileSync } from 'node:fs'
import { round } from './round.ts'

const env = (name: string, otherwise?: string) => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const file = (name: string) => readFileSync(env(name), 'utf8')
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))

const environment = env('ENVIRONMENT'), since = new Date()
// The keys are read before each round, so a new one counts without a restart.
const settings = () => ({
  environment, since, say,
  pave: env('PAVE', 'http://api.pavedroads.localhost:7080'),
  shelves: env('SHELVES', 'http://openbao.openbao.svc.cluster.local:8200'),
  passFor: (whom: 'pave' | 'shelves') => readFileSync(`${env('PASSES', '/var/run/secrets/letterbox')}/${whom}`, 'utf8').trim(),
  key: file('KEY_FILE'),
  permitKey: environment === 'production' ? file('PERMIT_KEY_FILE') : undefined,
})
process.on('SIGTERM', () => process.exit(0))

const told = new Map<string, object>()
let trouble = ''
for (;;) {
  try {
    await round(settings(), told)
    if (trouble) say('info', 'it works again')
    trouble = ''
  } catch (error) {
    const now = (error as Error).message
    if (now !== trouble) say('error', now)          // once, not every five seconds
    trouble = now
  }
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '5000'))))
}
