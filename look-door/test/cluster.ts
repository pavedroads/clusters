// A small cluster for the tests: one app with its copies, and beside them the real tool from ../look, reached the way Kubernetes does it.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

const TOOL = join(import.meta.dirname, '../../look/main.ts')
type Copy = { name: string, component: string, ready: boolean, tools: { spec: any, child: ChildProcessWithoutNullStreams }[] }

/** One piece of a WebSocket, from the server to the client. */
const piece = (bytes: Buffer, kind = 2) => Buffer.concat([Buffer.from(bytes.length < 126 ? [0x80 | kind, bytes.length] : [0x80 | kind, 126, bytes.length >> 8, bytes.length & 255]), bytes])
/** What a client sent. Its pieces are covered with four bytes each. */
function read(bytes: Buffer): { kind: number, text: Buffer }[] {
  const out = []
  for (let at = 0; at + 6 <= bytes.length;) {
    let size = bytes[at + 1] & 127, from = at + 2
    if (size === 126) { size = bytes.readUInt16BE(from); from += 2 }
    const mask = bytes.subarray(from, from + 4), text = Buffer.from(bytes.subarray(from + 4, from + 4 + size)).map((b, i) => b ^ mask[i % 4])
    out.push({ kind: bytes[at] & 15, text: Buffer.from(text) }); at = from + 4 + size
  }
  return out
}

export async function cluster(t: TestContext, { settings = { REFUND_WINDOW_DAYS: '120', CARD_PROCESSOR_KEY: 'sk-nobody-may-see' } as Record<string, string>, refuse = '' } = {}) {
  const proc = mkdtempSync(join(tmpdir(), 'app-')); mkdirSync(join(proc, 'root/tmp'), { recursive: true })
  writeFileSync(join(proc, 'environ'), Object.entries(settings).map(([k, v]) => `${k}=${v}\0`).join(''))
  // The app file in the image of the app says what is a setting. Whatever has KEY in its name is a secret here.
  const secret = (name: string) => name.includes('KEY'), names = Object.entries(settings)
  mkdirSync(join(proc, 'root/app')); writeFileSync(join(proc, 'root/app/app.yaml'), JSON.stringify({ name: 'refunds', components: { api: { settings: Object.fromEntries(names.filter(([k]) => !secret(k))), secrets: names.map(([k]) => k).filter(secret) } } }))
  const copy = (name: string, component = 'refunds-api', ready = true): Copy => ({ name, component, ready, tools: [] })
  const copies = [copy('refunds-api-b'), copy('refunds-api-a'), copy('refunds-api-0', 'refunds-api', false), copy('refunds-api-next-a', 'refunds-api-next')]
  const asked: string[] = [], ways = new Set<Socket>(), state = { refuse }, children: ChildProcessWithoutNullStreams[] = []
  const show = (one: Copy) => ({
    metadata: { name: one.name, namespace: 'dp-refunds' }, spec: { ephemeralContainers: one.tools.map(tool => tool.spec) },
    status: { conditions: [{ type: 'Ready', status: one.ready ? 'True' : 'False' }], ephemeralContainerStatuses: one.tools.map(tool => ({ name: tool.spec.name, state: tool.child.exitCode === null && tool.child.signalCode === null ? { running: {} } : { terminated: { reason: 'Completed' } } })) },
  })
  const server = createServer(async (q, a) => {
    let body = ''; for await (const part of q) body += part
    const url = new URL(q.url!, 'http://cluster'), end = (code: number, said: unknown) => a.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(said)), labels = url.searchParams.get('labelSelector')
    asked.push(`${q.method} ${url.pathname}`)
    if (q.headers.authorization !== 'Bearer pass for cluster') return end(401, {})
    if (url.pathname === '/api/v1/namespaces') return end(200, { items: labels === 'pavedroads.dev/app=refunds,openriti.dev/environment=production' ? [{ metadata: { name: 'dp-refunds' } }] : [] })
    if (url.pathname === '/api/v1/namespaces/dp-refunds/pods') return end(200, { items: copies.filter(one => labels === `app.kubernetes.io/name=${one.component}`).map(show) })
    const [, name, more] = /^\/api\/v1\/namespaces\/dp-refunds\/pods\/([^/]+)(\/ephemeralcontainers)?$/.exec(url.pathname) ?? [], one = copies.find(c => c.name === name)
    if (!one) return end(404, {})
    if (!more) return end(200, show(one))
    if (state.refuse) return end(403, { message: `admission webhook "ivpol.validate.kyverno.svc" denied the request: Policy sec-01-look error: failed to evaluate policy: ${state.refuse}` })
    const [spec] = JSON.parse(body).spec.ephemeralContainers, child = spawn(process.execPath, [TOOL], { env: { LOOK_AT: proc } }), tool = { spec, child }
    // The clock of the tool stands in its name. Outside a cluster it can't read that, so it ends here.
    const ends = setTimeout(() => child.kill(), Number(spec.name.slice(5)) * 1000 - Date.now()); child.once('exit', () => clearTimeout(ends))
    one.tools.push(tool); children.push(child)
    end(200, show(one))
  })
  server.on('upgrade', (q, way: Socket) => {
    const url = new URL(q.url!, 'http://cluster'), tool = copies.find(c => url.pathname === `/api/v1/namespaces/dp-refunds/pods/${c.name}/attach`)?.tools.find(one => one.spec.name === url.searchParams.get('container'))
    asked.push(`ATTACH ${url.pathname}`)
    if (!tool || tool.child.exitCode !== null || q.headers.authorization !== 'Bearer pass for cluster') return void way.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const key = createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    way.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\nSec-WebSocket-Protocol: v5.channel.k8s.io\r\n\r\n`)
    ways.add(way); way.on('close', () => ways.delete(way)); way.on('error', () => {})
    const out = (data: Buffer) => way.writable && way.write(piece(Buffer.concat([Buffer.from([1]), data])))
    tool.child.stdout.on('data', out); way.on('close', () => tool.child.stdout.off('data', out)); tool.child.once('exit', () => way.end(piece(Buffer.from([3, 232]), 8)))
    way.on('data', data => { for (const { kind, text } of read(data as Buffer)) if (kind === 8) way.end(piece(text, 8)); else if (text[0] === 0) tool.child.stdin.write(text.subarray(1)) })
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { for (const child of children) child.kill('SIGKILL'); server.close(); server.closeAllConnections(); for (const way of ways) way.destroy(); rmSync(proc, { recursive: true, force: true }) })
  const tools = () => copies.flatMap(one => one.tools.map(tool => ({ copy: one.name, ...tool })))
  return { url: `http://127.0.0.1:${(server.address() as any).port}`, copies, asked, ways, state, tools, runs: () => tools().filter(tool => tool.child.exitCode === null && tool.child.signalCode === null).length }
}
