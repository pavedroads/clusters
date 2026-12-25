// Brings each new line of guardrails/blocked.yaml into the list of this cluster, and names a blocked image that still runs. It stops nothing and takes no line away.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileOf } from './archive.ts'
import { figures, type Look, round, type World } from './round.ts'

const env = (name: string, otherwise: string) => process.env[name] ?? otherwise
const cluster = env('KUBERNETES', 'https://kubernetes.default.svc'), pass = env('PASS_FILE', '/var/run/secrets/kubernetes.io/serviceaccount/token')
const LIST = '/api/v1/namespaces/flux-system/configmaps/blocked', SOURCE = '/apis/source.toolkit.fluxcd.io/v1/namespaces/flux-system/gitrepositories/blocked'
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))

/** Kubernetes, with the program's own short pass. The certificate of the cluster comes from NODE_EXTRA_CA_CERTS. */
async function ask(method: string, path: string, body?: unknown): Promise<any> {
  const answer = await fetch(cluster + path, {
    method, signal: AbortSignal.timeout(10_000), body: body === undefined ? undefined : JSON.stringify(body),
    headers: { authorization: `Bearer ${readFileSync(pass, 'utf8').trim()}`, ...(body === undefined ? {} : { 'content-type': 'application/merge-patch+json' }) },
  })
  const said = await answer.json().catch(() => ({})) as any
  if (!answer.ok) throw new Error(`Kubernetes says no: ${answer.status} ${said.message ?? ''}`)
  return said
}

const world: World = {
  // Flux fetches the file from GitHub each minute, and keeps it in this cluster.
  async main() {
    const { spec, status } = await ask('GET', SOURCE), ready = status?.conditions?.find((one: any) => one.type === 'Ready')
    if (spec.suspend) throw new Error('somebody told Flux to stop fetching it')
    if (ready?.status !== 'True') throw new Error(`Flux did not fetch it: ${ready?.message ?? 'it has not tried yet'}`)
    const answer = await fetch(status.artifact.url, { signal: AbortSignal.timeout(10_000) })
    if (!answer.ok) throw new Error(`Flux does not hand it over: ${answer.status}`)
    const packed = new Uint8Array(await answer.arrayBuffer())
    if (`sha256:${createHash('sha256').update(packed).digest('hex')}` !== status.artifact.digest) throw new Error('what Flux handed over is not what it fetched')
    const text = fileOf(packed, 'blocked.yaml')
    if (text === undefined) throw new Error('there is no blocked.yaml on main')
    return text
  },
  here: async () => (await ask('GET', LIST)).data ?? {},
  add: lines => ask('PATCH', `${LIST}?fieldManager=blocked`, { data: lines }),
  pods: async () => (await ask('GET', '/api/v1/pods')).items,
}

let last: Look | undefined, ended = Date.now(), read = false, told: string | undefined
createServer((asked, answer) => {
  const [status, text] = asked.url === '/metrics' ? [200, last ? figures(last) : '']
    : asked.url === '/ready' ? [read ? 200 : 503, read ? 'the list was read' : 'the list was not read yet']
    : asked.url === '/health' ? [Date.now() - ended < 300_000 ? 200 : 503, 'the last round'] : [404, 'nothing here']
  answer.writeHead(status as number, { 'content-type': 'text/plain; charset=utf-8' }).end(text)
}).listen(Number(env('PORT', '8080')))
process.on('SIGTERM', () => process.exit(0))

for (;;) {
  let now = ''
  try {
    last = await round(world)
    read ||= !last.trouble || last.trouble.what === 'only-here'
    for (const [image, record] of Object.entries(last.added)) say('info', `blocked from now on: sha256:${image} (${record})`)
    now = [last.trouble && `the list on main, ${last.trouble.what}: ${last.trouble.says}`, ...last.runs.map(run => `${run.namespace}/${run.pod} runs a blocked image: ${run.image} (${run.record})`)].filter(Boolean).join('. ')
  } catch (error) {
    now = (error as Error).message      // Kubernetes itself does not answer. The list stands as it is, and so does the rule.
    if (last) last = { ...last, trouble: { what: 'not-fetched', says: now } }
  }
  if (now !== told) say(now ? 'error' : 'info', now || 'the list is as it stands on main, and no blocked image runs')      // once, not every twenty seconds
  told = now; ended = Date.now()
  await new Promise(done => setTimeout(done, Number(env('EVERY_MS', '20000'))))
}
