// What a look inside shows of a running app. It only reads, and it never shows a secret: whatever is not surely harmless is hidden.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { lookup } from 'node:dns/promises'

const HIDDEN = '(hidden)'
const SECRET_NAME = /key|secret|token|pass|pwd|credential|private|salt|seed|cookie|session|auth|sign|cert|dsn|mail|phone/i
/** Short plain words and small numbers. A long word, or letters and digits mixed, could be a key. Many digits could be a card. */
function harmless(value: string): boolean {
  const words = value.split(/[ .,:_/-]+/), mixed = words.filter(word => /\d/.test(word) && /[a-z]/i.test(word)).join('')
  return /^-?[a-z0-9 .,:_/-]{1,60}$/i.test(value) && words.every(word => word.length <= 15) && mixed.length <= 8 && value.replace(/\D/g, '').length <= 12
}

/** The value of one setting, as somebody with a look may see it. */
export function shown(name: string, value: string): string {
  if (value === '') return '(empty)'
  if (SECRET_NAME.test(name)) return HIDDEN
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && URL.canParse(value)) {
    const { protocol, username, password, host, pathname, search, hash } = new URL(value)
    return `${protocol}//${username || password ? `${HIDDEN}@` : ''}${host}${pathname === '/' || pathname === '' ? '' : harmless(pathname) ? pathname : `/${HIDDEN}`}${search || hash ? HIDDEN : ''}`
  }
  return harmless(value) ? value : HIDDEN
}

/** `proc` is the folder of the app's first program: /proc/1, because the look shares the app's view of its programs. */
export const environmentOf = (proc: string): [string, string][] => readFileSync(`${proc}/environ`, 'utf8').split('\0').filter(line => line.includes('=')).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])

export const settings = (proc: string): string[] => environmentOf(proc).sort(([a], [b]) => a < b ? -1 : 1).map(([name, value]) => `${name} = ${shown(name, value)}`)

const STATES: { [number: string]: string } = { '01': 'open', '02': 'waits for an answer', '06': 'just closed', '08': 'the other side has closed' }
const address = (text: string) => {
  const [ip, port] = text.split(':'), bytes = Buffer.from(ip, 'hex'), four = bytes.subarray(-4).reverse().join('.')
  return { port: parseInt(port, 16), host: bytes.length === 4 || /^0{16}F{4}0{4}|^0{16}0{4}F{4}/.test(ip) ? four : ip === '0'.repeat(32) ? '0.0.0.0' : `[${ip.toLowerCase()}]` }
}
/** Where it listens, and to whom it speaks. The names come from the app's own settings. */
export async function connections(proc: string, find = async (host: string) => (await lookup(host, { all: true })).map(a => a.address)): Promise<string[]> {
  const names = new Map<string, string>()
  for (const [name, value] of environmentOf(proc)) if (/_URL$/.test(name) && URL.canParse(value)) for (const ip of await find(new URL(value).hostname).catch(() => [])) names.set(ip, name)
  const rows = ['tcp', 'tcp6'].flatMap(file => existsSync(`${proc}/net/${file}`) ? readFileSync(`${proc}/net/${file}`, 'utf8').trim().split('\n').slice(1) : []).map(line => line.trim().split(/\s+/))
  const listens = new Set(rows.filter(r => r[3] === '0A').map(r => address(r[1]).port)), counts = new Map<string, number>()
  for (const [, here, there, state] of rows) {
    if (!STATES[state]) continue
    const mine = address(here), other = address(there), line = `${listens.has(mine.port) ? `calls at ${mine.port}` : `to ${names.get(other.host) ?? other.host}:${other.port}`}: ${STATES[state]}`
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  return [`listens at ${[...listens].sort((a, b) => a - b).join(', ') || 'no port'}`, ...[...counts].sort().map(([line, n]) => `${n} ${line}`)]
}

const MiB = (bytes: number) => `${Math.round(bytes / 1_048_576)} MiB`
const line = (file: string) => { try { return readFileSync(file, 'utf8').trim() } catch { return '' } }
export function memory(proc: string): string[] {
  const status = line(`${proc}/status`), of = (word: string) => new RegExp(`^${word}:\\s+(\\S+)`, 'm').exec(status)?.[1] ?? '?', group = `${proc}/root/sys/fs/cgroup`, limit = line(`${group}/memory.max`), uses = Number(line(`${group}/memory.current`))
  const since = Number(line('/proc/stat').match(/^btime (\d+)/m)?.[1]) + Number(line(`${proc}/stat`).replace(/^.*\) /, '').split(' ')[19]) / 100
  let files: number | string = '?'; try { files = readdirSync(`${proc}/fd`).length } catch { /* not ours to see */ }
  const killed = /^oom_kill (\d+)/m.exec(line(`${group}/memory.events`))?.[1]
  return [`runs since ${new Date(since * 1000).toISOString().slice(0, 19)}Z`, `memory of the program: ${MiB(Number(of('VmRSS')) * 1024)}`, ...(uses ? [`memory of its container: ${MiB(uses)}${/^\d+$/.test(limit) ? ` of ${MiB(Number(limit))}` : ''}`] : []), ...(Number(killed) ? [`stopped for too much memory: ${killed} times`] : []), `threads: ${of('Threads')}`, `open files and connections: ${files}`]
}

/** Names, sizes and ages of what the app wrote. Never what stands in it. */
export function files(proc: string, now = Date.now()): string[] {
  const all: { path: string, size: number, age: number }[] = []
  const walk = (path: string, deep = 0) => { for (const entry of readdirSync(`${proc}/root${path}`, { withFileTypes: true })) { const at = `${path}/${entry.name}`; if (entry.isDirectory() && deep < 5) { try { walk(at, deep + 1) } catch { /* not ours to see */ } } else if (entry.isFile()) { const { size, mtimeMs } = statSync(`${proc}/root${at}`); all.push({ path: at, size, age: now - mtimeMs }) } } }
  try { walk('/tmp') } catch { return ['/tmp can\'t be read'] }
  const biggest = all.sort((a, b) => b.size - a.size).slice(0, 30)
  return [`${all.length} files in /tmp, ${MiB(all.reduce((sum, f) => sum + f.size, 0))}`, ...biggest.map(f => `${f.path.split('/').map(part => harmless(part) || part === '' ? part : HIDDEN).join('/')}  ${f.size < 1_048_576 ? `${Math.ceil(f.size / 1024)} KiB` : MiB(f.size)}, ${Math.round(f.age / 60_000)} min old`)]
}

export async function health(proc: string): Promise<string[]> {
  const port = environmentOf(proc).find(([name]) => name === 'PORT')?.[1] ?? '8080'
  return Promise.all(['/health', '/ready'].map(async path => {
    const start = performance.now()
    return fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(5_000), redirect: 'manual' }).then(a => `${path} says ${a.status} after ${Math.round(performance.now() - start)} ms`, e => `${path} gives no answer: ${e.cause?.code ?? e.name}`)
  }))
}

/** When the look ends. Its container is called look-<end in seconds>, and its own list of mounts names it. Without that: an hour from now, and never later. */
export function endOf(mounts: string, now = Date.now()): number {
  const seconds = Number(/\/containers\/look-(\d{10})\/\S+ \/dev\/termination-log/.exec(mounts)?.[1])
  return Math.min(seconds ? seconds * 1000 : Infinity, now + 3_600_000)
}
