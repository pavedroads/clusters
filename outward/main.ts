// The one way out to a partner. Each partner has a port of its own. Every call leaves one line: who, to whom, which words, never a value.
import { existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { endpoints, whoIs } from './callers.ts'
import { no, partnerPort, read, type Partner } from './partners.ts'
import { answerAs, replyOf } from './pretend.ts'

const env = (name: string, otherwise: string) => process.env[name] ?? otherwise
const FOLDER = env('PARTNERS', '/etc/partners')       // the files of guardrails/partners
const DOWN = env('DOWN', '/etc/down')                 // for a drill: a file with the name of a partner takes that partner down
const REPLY_AFTER = Number(env('REPLY_AFTER_MS', '2000')), LOOK_EVERY = Number(env('LOOK_EVERY_MS', '5000'))
const say = (level: string, text: string, more: object = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), level, text, ...more }))

const who = whoIs(process.env.ENDPOINTS_URL ? async () => (await (await fetch(process.env.ENDPOINTS_URL!)).json() as any).items : endpoints)
let partners = new Map<string, Partner>()

async function text(request: IncomingMessage): Promise<string> {
  let all = ''
  for await (const part of request.setEncoding('utf8')) if ((all += part).length > 100_000) throw Object.assign(new Error('That is more than 100,000 letters.'), { status: 413 })
  return all
}

async function serve(name: string, request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', 'http://here'), method = request.method ?? 'GET'
  let caller, fields: string[] = [], status = 500, body: object = {}
  try {
    caller = await who(request.socket.remoteAddress ?? '').catch(() => { throw Object.assign(new Error(`We can't see who is calling right now. Try again in a minute.`), { status: 503 }) })
    const sent = await text(request), partner = partners.get(name)
    let said: unknown
    try { said = sent ? JSON.parse(sent) : {} } catch { throw Object.assign(new Error('Send JSON. Then we can see which data leaves us.'), { status: 400 }) }
    fields = [...new Set([...(Array.isArray(said) ? said : [said]).flatMap(one => Object.keys(one ?? {})), ...url.searchParams.keys()])]
    const why = partner ? no(partner, caller, fields) : `${name} is closed for everybody.`
    if (why) throw Object.assign(new Error(why), { status: 403 })
    if (existsSync(`${DOWN}/${name}`)) throw Object.assign(new Error(`${name} does not answer.`), { status: 503 })
    const asked = { method, path: url.pathname, key: String(request.headers['idempotency-key'] ?? '') || undefined, pass: /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] }
    const answer = answerAs(partner!, caller!, asked), reply = replyOf(partner!, caller!, asked, answer);
    ({ status, body } = answer)
    if (reply) setTimeout(() => fetch(reply.url, { method: 'POST', body: reply.body, headers: { 'content-type': 'application/json', 'x-signature': reply.signature }, signal: AbortSignal.timeout(10_000) })
      .then(r => say('info', `${name} replied to ${caller!.app}: ${r.status}`), e => say('warn', `${name} could not reply to ${caller!.app}: ${e.cause?.code ?? e.message}`)), REPLY_AFTER).unref()
  } catch (error) {
    status = (error as any).status ?? 500
    body = { message: status === 500 ? 'Something went wrong here. Platform can see it.' : (error as Error).message }
    if (status === 500) say('error', String(error))
  }
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  say(status < 400 ? 'info' : 'warn', `${caller ? `${caller.app}/${caller.component} in ${caller.environment}` : 'somebody unknown'} called ${name}: ${status}`, { method, path: url.pathname, fields, ...(status < 400 ? {} : { why: (body as any).message }) })
}

const open = new Map<string, Server>()
let trouble = new Set<string>()
function look() {
  const now = new Set<string>()
  try { partners = read(FOLDER, partners, line => now.add(line)) } catch (error) { now.add(`${FOLDER} can't be read: ${(error as Error).message}`) }
  for (const line of now) if (!trouble.has(line)) say('error', line)
  trouble = now
  for (const name of partners.keys()) if (!open.has(name)) {
    open.set(name, createServer((request, response) => void serve(name, request, response)).listen(partnerPort(name)))
    say('info', `${name} has the port ${partnerPort(name)}`)
  }
}
look()
setInterval(look, LOOK_EVERY)
createServer((_, response) => response.writeHead(partners.size ? 200 : 503).end()).listen(Number(env('HEALTH_PORT', '8080')))
process.on('SIGTERM', () => { for (const server of open.values()) server.close(); setTimeout(() => process.exit(0), 5_000).unref() })
