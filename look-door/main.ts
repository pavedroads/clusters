// The door for looks of one cluster. Every second it asks Pave whether somebody may look into an app here, and does what the permit allows. Nobody can call it.
import { readFileSync } from 'node:fs'
import { Cluster } from './cluster.ts'
import { Door } from './door.ts'

const env = (name: string, otherwise?: string) => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))
const pass = (name: string) => () => readFileSync(`${env('PASSES', '/var/run/secrets/look-door')}/${name}`, 'utf8').trim()

const door = new Door({
  pave: env('PAVE', 'http://api.pavedroads.localhost:7080'), pass: pass('pave'),
  cluster: new Cluster(env('CLUSTER', `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`), pass('cluster'), text => say('warn', text)),
  tool: env('TOOL'), environments: env('ENVIRONMENTS').split(','), permitKey: readFileSync(env('PERMIT_KEY_FILE'), 'utf8'), say,
})
process.on('SIGTERM', () => process.exit(0))

let trouble = ''
for (;;) {
  try {
    await door.round()
    if (trouble) say('info', 'it works again')
    trouble = ''
  } catch (error) {
    const now = (error as Error).message
    if (now !== trouble) say('error', now)          // once, not every second
    trouble = now
  }
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '1000'))))
}
