// Plays GitHub for the check. Whoever comes is the account whose number was named last: GET /i-am/4711
// node check/stand-in-github.ts 17081
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

let number = 4711
const port = Number(process.argv[2] ?? 17081)
const codes = new Map<string, { number: number, proof: string, back: string }>(), tokens = new Map<string, number>()

createServer(async (request, response) => {
  let body = ''
  for await (const part of request) body += part
  const url = new URL(request.url!, `http://127.0.0.1:${port}`), form = new URLSearchParams(body)
  const say = (code: number, what: unknown) => response.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(what))

  if (url.pathname.startsWith('/i-am/')) { number = Number(url.pathname.slice(6)); return say(200, { number }) }
  if (url.pathname === '/login/oauth/authorize') {
    const back = new URL(url.searchParams.get('redirect_uri')!), code = randomUUID()
    codes.set(code, { number, proof: url.searchParams.get('code_challenge') ?? '', back: back.href })
    back.searchParams.set('code', code)
    back.searchParams.set('state', url.searchParams.get('state')!)
    return response.writeHead(302, { location: back.href }).end()
  }
  if (url.pathname === '/login/oauth/access_token') {
    const was = codes.get(form.get('code') ?? '')
    codes.delete(form.get('code') ?? '')
    const proof = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    const right = was && proof === was.proof && form.get('redirect_uri') === was.back && form.get('client_secret') === 'stand-in'
    const token = randomUUID()
    if (right) tokens.set(token, was.number)
    const answer: Record<string, string> = right ? { access_token: token, token_type: 'bearer', scope: '' } : { error: 'bad_verification_code' }
    if (request.headers.accept?.includes('application/json')) return say(200, answer)
    return response.writeHead(200, { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }).end(new URLSearchParams(answer).toString())
  }
  if (url.pathname === '/user') {
    const who = tokens.get((request.headers.authorization ?? '').replace(/^Bearer /, ''))
    return who ? say(200, { login: `account-${who}`, id: who, type: 'User', name: null, email: null }) : say(401, { message: 'Bad credentials' })
  }
  say(404, { message: 'Not Found' })
}).listen(port, '127.0.0.1')
