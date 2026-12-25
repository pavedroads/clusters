// The one way out to a partner. Each partner has a port of its own. Every call leaves one line: who, to whom, which words, never a value.
import { existsSync } from 'node:fs'
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { Books, type Reply } from './books.ts'
import { endpoints, whoIs } from './callers.ts'
import { mayCall, partnerPort, read, tooMuch, words, type Caller, type Partner } from './partners.ts'
import { answerAs } from './pretend.ts'

const env = (name: string, otherwise: string) => process.env[name] ?? otherwise
const FOLDER = env('PARTNERS', '/etc/partners')       // the files of security-guardrails/partners
const DOWN = env('DOWN', '/etc/down')                 // for a drill: a file with the name of a partner takes that partner down
const DOOR = env('DOOR', '')                          // for tests: where every reply goes, whatever its name
const LOOK_EVERY = Number(env('LOOK_EVERY_MS', '5000')), TRY_AGAIN = Number(env('TRY_AGAIN_MS', '5000'))
const say = (level: string, text: string, more: object = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text, ...more }))

const who = whoIs(process.env.ENDPOINTS_URL ? async () => (await (await fetch(process.env.ENDPOINTS_URL!)).json() as any).items : endpoints)
const books = new Books(env('BOOKS', '/var/lib/outward/books.jsonl'))
let partners = new Map<string, Partner>()

async function text(request: IncomingMessage): Promise<string> {
  let all = ''
  for await (const part of request.setEncoding('utf8')) if ((all += part).length > 100_000) throw Object.assign(new Error('That is more than 100,000 letters.'), { status: 413 })
  return all
}

async function serve(name: string, asked: IncomingMessage, response: ServerResponse) {
  const url = URL.parse(asked.url ?? '/', 'http://here'), path = url?.pathname ?? 'an address that nobody can read', method = asked.method ?? 'GET'
  let caller: Caller | undefined, fields: string[] = [], status = 500, body: object = {}
  const refuse = (status: number, why?: string) => { if (why) throw Object.assign(new Error(why), { status }) }
  try {
    if (!url) throw Object.assign(new Error('Nobody can read this address. It begins with one /, such as /charges.'), { status: 400 })
    const found = await who(asked.socket.remoteAddress ?? '').catch(() => refuse(503, `We can't see who is calling right now. Try again in a minute.`))
    if (!found) refuse(503, `We can't see yet who is calling. Try again in a second.`)      // never 403: an app takes that for a no
    if (found !== 'no app') caller = found ?? undefined
    const sent = await text(asked), partner = partners.get(name)
    let said: unknown = Object.fromEntries(url.searchParams)
    if (sent) try { said = JSON.parse(sent) } catch { refuse(400, 'Send JSON. Then we can see which data leaves us.') }
    if (said === null || typeof said !== 'object') refuse(400, 'Send words with values, such as {"amount": 1250}.')
    fields = [...new Set([...words(said), ...url.searchParams.keys()])]
    refuse(403, partner ? mayCall(partner, caller) : `${name} is closed for everybody.`)
    refuse(422, tooMuch(partner!, caller!, fields))
    refuse(503, existsSync(`${DOWN}/${name}`) ? `${name} does not answer.` : undefined)
    const answer = answerAs(partner!, caller!, { method, path, said, key: String(asked.headers['idempotency-key'] ?? ''), pass: /^Bearer (.+)$/.exec(asked.headers.authorization ?? '')?.[1] ?? '' }, books);
    ({ status, body } = answer)
    if (answer.after) await wait(answer.after)
  } catch (error) {
    status = (error as any).status ?? 500
    body = { message: status === 500 ? 'Something went wrong here. Platform can see it.' : (error as Error).message }
    if (status === 500) say('error', String(error))
  }
  response.writeHead(status, { 'content-type': 'application/json', 'x-pretend': 'this partner is invented' }).end(JSON.stringify(body))
  say(status < 400 ? 'info' : 'warn', `${caller ? `${caller.app}/${caller.component} in ${caller.environment}` : 'somebody unknown'} called ${name}: ${status}`, { method, path, fields, ...(status < 400 ? {} : { why: (body as any).message }) })
}

/** The status, or why there was none. */
const post = (url: string, body: string, headers: Record<string, string>) => new Promise<any>(done => {
  const { host, pathname } = new URL(url), [hostname, port] = (DOOR || host).split(':')
  request({ hostname, port, path: pathname, method: 'POST', headers: { ...headers, host }, signal: AbortSignal.timeout(5_000) }, answer => { answer.resume(); done(answer.statusCode) })
    .on('error', (e: any) => done(e.code ?? e.message)).end(body)
})

/** A partner that answers later tries again until its signature is five minutes old. One call at a time to each app in each environment, so an app that never answers holds up only itself. */
const trying = new Map<string, number>(), busy = new Set<string>()
async function replyTo(key: string, { url, body, signature, at }: Reply) {
  const [partner, app] = key.split('/'), late = Date.now() - at
  trying.set(key, Date.now() + Math.max(TRY_AGAIN, late))
  const answer = await post(url, body, { 'content-type': 'application/json', 'partner-signature': signature })
  say(answer < 300 ? 'info' : 'warn', `${partner} replied to ${app}: ${answer}`)
  if (answer < 300 || late > 280_000) { books.write({ key, replied: true }); trying.delete(key) }
}
setInterval(() => {
  for (const [key, owed] of books.owed) {
    const to = new URL(owed.url).host
    if (busy.has(to) || Date.now() < (trying.get(key) ?? owed.at)) continue
    busy.add(to)
    replyTo(key, owed).catch(error => say('error', String(error))).finally(() => busy.delete(to))
  }
}, 250)

const open = new Map<string, Server>()
let trouble = new Set<string>()
function look() {
  const now = new Set<string>()
  try { partners = read(FOLDER, partners, line => now.add(line)) } catch (error) { now.add(`${FOLDER} can't be read: ${(error as Error).message}`) }
  for (const line of now) if (!trouble.has(line)) say('error', line)
  trouble = now
  for (const name of partners.keys()) if (!open.has(name)) {
    open.set(name, createServer((asked, response) => void serve(name, asked, response)).listen(partnerPort(name)))
    say('info', `${name} has the port ${partnerPort(name)}`)
  }
}
look()
setInterval(look, LOOK_EVERY)
createServer((_, response) => response.writeHead(partners.size ? 200 : 503).end()).listen(Number(env('HEALTH_PORT', '8080')))
process.on('SIGTERM', () => { for (const server of open.values()) server.close(); setTimeout(() => process.exit(0), 5_000).unref() })
