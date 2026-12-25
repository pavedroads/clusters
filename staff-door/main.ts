// The door for our own people. The private gateway asks it before each call (Envoy's external authorisation, over HTTP).
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { Door } from './door.ts'
import { Pages, routesOfThisCluster, type Route } from './pages.ts'
import { Seal } from './seal.ts'
import { SignIn } from './sign-in.ts'

const env = (name: string, otherwise?: string): string => process.env[name] ?? otherwise ?? (() => { throw new Error(`${name} is missing`) })()
const say = (level: string, text: string, more: object = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text, ...more }))

const { ROUTES_URL } = process.env                    // for tests: a list of routes that no Kubernetes gave
const pages = new Pages(ROUTES_URL ? async () => (await (await fetch(ROUTES_URL)).json() as { items: Route[] }).items : routesOfThisCluster)
const door = new Door({ pages, seal: new Seal(readFileSync(env('KEY_FILE'), 'utf8').trim()), signIn: new SignIn(env('ISSUER')), address: env('ADDRESS'), say })

// Whatever goes wrong with one call, the next one finds this program standing. A 500 lets nobody in.
const server = createServer((asked, response) => {
  door.answer({ method: asked.method ?? 'GET', path: asked.url ?? '/', headers: asked.headers })
    .then(said => response.writeHead(said.status, { ...said.headers, 'content-length': Buffer.byteLength(said.body) }).end(asked.method === 'HEAD' ? '' : said.body))
    .catch(error => { say('error', String(error)); if (!response.headersSent) response.writeHead(500); response.end() })
})
// The gateway closes a quiet connection after an hour. If we did it first, a call could arrive at a closing one, and somebody would be refused.
server.keepAliveTimeout = 65 * 60_000
server.listen(Number(env('PORT', '8080')))
createServer((_, response) => response.writeHead(pages.ready ? 200 : 503).end()).listen(Number(env('HEALTH_PORT', '8081')))

let trouble = ''
async function look(): Promise<void> {
  const now = await pages.look().then(() => '', error => (error as Error).message)
  if (now !== trouble) say(now ? 'error' : 'info', now ? `the routes can't be read: ${now}` : 'the routes can be read')
  trouble = now
}
void look()
setInterval(look, Number(env('LOOK_EVERY_MS', '3000')))

process.on('SIGTERM', () => { server.close(() => process.exit(0)); setInterval(() => server.closeIdleConnections(), 100) })
