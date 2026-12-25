// The emergency key: when Pave, GitHub, the sign-in or the platform cluster is down, one touch puts an app in production back, or stops it.
// Nothing else is possible here. Every use and every refused try stands at /v1/uses, where the check from outside reads it and calls Security.
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { appsIn, begin, finish, letGo, type App } from './cells.ts'
import { kubernetes } from './kube.ts'
import { Refused, Touches, type Keys } from './touch.ts'

const env = (name: string, otherwise: string) => process.env[name] ?? otherwise
const ADDRESS = env('ADDRESS', 'http://by-hand.production.pavedroads.localhost:7080'), KEYS_FILE = env('KEYS_FILE', '/etc/by-hand/keys.json')
const GIT = env('GIT', 'https://raw.githubusercontent.com/pavedroads/platform-deployments/main')
const kube = kubernetes(env('KUBERNETES', `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`), process.env.PASS_FILE)
const say = (level: string, text: string) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text }))
const touches = new Touches(ADDRESS)
/** Read each time, so a new line counts without a restart. */
function keys(): Keys {
  try { return JSON.parse(readFileSync(KEYS_FILE, 'utf8')) } catch { throw new Error('The list of keys can\'t be read, so no key counts. It stands in the repository platform-clusters, in programs/by-hand.yaml.') }
}
const refused: { at: string, why: string }[] = [], working = new Map<string, App>()

/** Goes on in the background: the page shows how far it is. The newest use of a cell wins: the older one sees it there and ends, and then the newer one begins. */
function work(one: App) {
  const busy = working.get(one.cell)
  if (busy && busy.use!.at >= one.use!.at) return
  working.set(one.cell, one)
  if (busy) return
  finish(kube, one).then(state => say('error', `EMERGENCY KEY: ${one.app} is ${state}`), error => say('error', `EMERGENCY KEY: ${one.app}: ${error.message}. The next try comes in ten seconds`))
    .finally(() => { const next = working.get(one.cell)!; working.delete(one.cell); if (next !== one) work(next) })
}

async function body(request: IncomingMessage): Promise<any> {
  let text = ''
  for await (const part of request.setEncoding('utf8')) if ((text += part).length > 20_000) throw new Refused('That is too much at once.')
  try { return JSON.parse(text) } catch { throw new Refused('That was no JSON.') }
}
async function appCalled(name: unknown): Promise<App> {
  const one = (await appsIn(kube)).find(a => a.app === name)
  if (!one) throw new Refused(`There is no app ${String(name).slice(0, 64)} in production.`)
  return one
}

const FILES: { [path: string]: [file: string, type: string] } = { '/': ['page.html', 'text/html'], '/page.js': ['page.js', 'text/javascript'], '/page.css': ['page.css', 'text/css'] }
const HEAD = { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' }
const ROUTES: { [call: string]: (request: IncomingMessage) => Promise<object> } = {
  'GET /v1/apps': async () => ({ apps: (await appsIn(kube)).map(({ app, back, marked, use }) => ({ app, canGoBack: Object.keys(back).length > 0, ...(marked && use ? { use: { do: use.do, who: use.who, at: use.at, state: use.state } } : {}) })), keys: Object.values(keys()).flat().map(k => k.id) }),
  // The last ten of each app, and the newest at the end: Pave takes over the last one, and Security hears of each.
  'GET /v1/uses': async () => ({ uses: (await appsIn(kube)).flatMap(({ app, use }) => use ? [...use.before ?? [], use].map(one => ({ app, do: one.do, who: one.who, at: one.at, state: one.state, ...(one.over ? { over: one.over } : {}) })) : []), refused }),
  'POST /v1/ask': async request => {
    const { do: act, app } = await body(request)
    if (act !== 'back' && act !== 'stop') throw new Refused('This key can go back or stop. Nothing else.')
    return { challenge: touches.ask({ do: act, app: (await appCalled(app)).app }) }
  },
  'POST /v1/do': async request => {
    const { person, act } = touches.check(await body(request), keys())
    const one = await begin(kube, await appCalled(act.app), act.do, person)
    say('error', `EMERGENCY KEY: ${person} ${act.do === 'back' ? 'goes back with' : 'stops'} ${act.app}`)
    work(one)
    return { says: act.do === 'back' ? `${act.app} goes back. That takes about a minute.` : `${act.app} stops. Its data stays.` }
  },
}

const server = createServer(async (request, response) => {
  const path = (request.url ?? '/').split('?')[0], call = `${request.method} ${path}`, file = request.method === 'GET' ? FILES[path] : undefined
  const end = (status: number, said: object) => response.writeHead(status, { ...HEAD, 'content-type': 'application/json' }).end(JSON.stringify(said))
  if (file) return response.writeHead(200, { ...HEAD, 'content-type': `${file[1]}; charset=utf-8` }).end(readFileSync(new URL(file[0], import.meta.url)))
  if (path === '/health') return end(200, {})
  if (!Object.hasOwn(ROUTES, call)) return end(404, { message: 'There is no such address.' })
  try { end(200, await ROUTES[call](request)) } catch (error) {
    const why = (error as Error).message
    if (call === 'POST /v1/do') { refused.unshift({ at: new Date().toISOString(), why }); refused.length = Math.min(refused.length, 100); say('error', `EMERGENCY KEY refused: ${why}`) } else if (!(error instanceof Refused)) say('error', why)
    end(error instanceof Refused ? 403 : 503, { message: why })
  }
})
// The gateway closes a quiet connection after an hour. If we did it first, a touch could arrive at a closing one and be lost.
server.keepAliveTimeout = 65 * 60_000
server.listen(Number(env('PORT', '8080')))

// What was cut off by a restart, or did not work, is taken up again.
async function look() {
  for (const one of await appsIn(kube)) if (one.marked && one.use?.state === 'at work') work(one)
}
void look().catch(error => say('error', error.message))
setInterval(() => void look().catch(error => say('error', error.message)), Number(env('LOOK_EVERY_MS', '10000')))
// The delivery leaves a cell alone while it has the mark. The mark goes when Git says the same. While GitHub is down it stays.
async function askGit() {
  for (const one of await appsIn(kube)) if (one.marked && one.use && one.use.state !== 'at work') {
    const file = await fetch(`${GIT}/apps/${one.app}/production.yaml`, { signal: AbortSignal.timeout(10_000) }).then(a => a.ok ? a.text() : '', () => '')
    if (await letGo(kube, one, file)) say('error', `EMERGENCY KEY: Git says the same about ${one.app} now, so the delivery goes on`)
  }
}
setInterval(() => void askGit().catch(error => say('error', error.message)), Number(env('ASK_GIT_EVERY_MS', '60000')))
process.on('SIGTERM', () => process.exit(0))
