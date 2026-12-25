// Once an hour, in production: tries two things that the last check has to refuse. Ends well only when both were refused. Everything else calls Security (alarms/last-check.yaml).
import { readFileSync } from 'node:fs'
import { found, tries, type Found } from './tries.ts'

const env = (name: string, otherwise?: string): string => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is not set`) })()
const cluster = env('KUBERNETES', `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`), pass = env('PASS_FILE', '/var/run/secrets/kubernetes.io/serviceaccount/token')
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))

const all = tries({ image: env('IMAGE'), cell: env('CELL'), own: { namespace: env('NAMESPACE'), pod: env('POD') } })
const results = new Map<string, Found>()
// The check may start anew just now, or our store. So a missing answer is asked for again, for a minute and a half.
for (let turn = 1; turn <= 5; turn++) {
  for (const { what, asked, no } of all) {
    if ((results.get(what) ?? 'no answer') !== 'no answer') continue
    let result: Found = 'no answer', text = ''
    try {
      const answer = await fetch(cluster + asked.path, { method: asked.method, signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${readFileSync(pass, 'utf8').trim()}`, 'content-type': asked.type }, body: JSON.stringify(asked.body) })
      text = await answer.text(); result = found(answer.status, text, no)
    } catch (error) { text = (error as Error).message }
    results.set(what, result)
    if (result === 'refused') say('info', `${what}: refused, as it has to be`)
    else if (result === 'let in') say('error', `${what}: LET IN. The last check is open here, and everything starts`)
    else say('warn', `${what}: no answer that counts. ${text.replace(/\s+/g, ' ').slice(0, 400)}`)
  }
  if (![...results.values()].includes('no answer')) break
  if (turn < 5) await new Promise(done => setTimeout(done, Number(env('PAUSE_MS', '20000'))))
}
const open = [...results.values()]
process.exitCode = open.includes('let in') ? 1 : open.includes('no answer') ? 2 : 0
