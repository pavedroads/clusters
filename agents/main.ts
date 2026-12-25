// The place where the tasks of our agents run. Every five seconds it asks Pave which tasks are open, and gives each one a workspace of its own.
// It can start one form of a pod, in one namespace, and nothing else. It never sees what a task reads or writes.
import { getServers } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { readFileSync } from 'node:fs'
import { kubernetes } from './kube.ts'
import { look, type Task } from './round.ts'

const env = (name: string, otherwise?: string) => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))
const cluster = kubernetes(env('KUBERNETES', `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`), process.env.PASS_FILE)

async function tasks(): Promise<Task[]> {
  const answer = await fetch(`${env('PAVE')}/v1/tasks`, { redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${readFileSync(env('PAVE_PASS_FILE'), 'utf8').trim()}` } })
  if (!answer.ok) throw new Error(`Pave said no to GET /v1/tasks: ${answer.status}`)
  return (await answer.json() as { tasks: Task[] }).tasks
}

/** "what=name:port" with the number in the place of the name. */
async function numbered(way: string): Promise<string> {
  const [, before = '', name, port] = /^(.*=|)([^=:/]+):(\d+)$/.exec(way.trim()) ?? []
  if (!name) throw new Error(`"${way}" is no address`)
  return `${before}${(await lookup(name, 4)).address}:${port}`
}
const numbers = async () => ({
  'pavedroads.dev/pave': `http://${await numbered(env('PAVE').replace('http://', ''))}`,
  'pavedroads.dev/model': `http://${await numbered(env('MODEL').replace('http://', ''))}`,
  'pavedroads.dev/shut': (await Promise.all(env('SHUT').split(',').map(one => one.trim()).filter(Boolean).map(numbered))).join(', '),
  'pavedroads.dev/name-server': getServers()[0] ?? '',
})

process.on('SIGTERM', () => process.exit(0))
const over = new Map<string, number>()
let trouble = ''
for (;;) {
  try {
    await look({ tasks, cluster, numbers, say, over, most: Number(env('MOST', '2')) })
    if (trouble) say('info', 'it works again')
    trouble = ''
  } catch (error) {
    const now = (error as Error).message
    if (now !== trouble) say('error', now)          // once, not every five seconds
    trouble = now
  }
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '5000'))))
}
