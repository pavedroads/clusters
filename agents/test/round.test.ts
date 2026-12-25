import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { look, type Pod, type Task } from '../round.ts'

const task = (name: string, more: Partial<Task> = {}): Task => ({ task: name, agent: 'upkeep', began: null, ...more })
const MINUTE = 60_000

/** A cluster in memory, and a Pave that names some tasks. The clock stands until a test moves it. */
function world(tasks: Task[]) {
  const pods = new Map<string, any>(), lines: string[] = [], over = new Map<string, number>()
  const w = {
    tasks, pods, lines, now: Date.parse('2026-12-25T04:00:00Z'), away: false, refuses: '',
    end(name: string, phase = 'Failed') { pods.get(name).status = { phase, containerStatuses: [{ state: { terminated: { finishedAt: new Date(w.now).toISOString() } } }] } },
    look: () => look({
      over, now: () => w.now, say: (level, text) => lines.push(`${level}: ${text}`), numbers: async () => ({ 'pavedroads.dev/pave': 'http://10.43.0.7:8080' }),
      tasks: async () => { if (w.away) throw new Error('Pave does not answer'); return w.tasks },
      cluster: {
        form: async () => ({ metadata: { labels: { 'app.kubernetes.io/name': 'task' } }, spec: { restartPolicy: 'Never', serviceAccountName: 'nobody' } }),
        pods: async () => [...pods.values()] as Pod[],
        start: async (pod: any) => { if (pod.spec.serviceAccountName === w.refuses) throw new Error('there is no such account'); pods.set(pod.metadata.name, { ...pod, status: { phase: 'Running' } }) },
        remove: async name => { pods.delete(name) },
      },
    }),
  }
  return w
}

test('Each task gets a workspace of its own, with the name of the task and the account of its agent', async () => {
  const w = world([task('r-1042')])
  await w.look(); await w.look()
  assert.deepEqual([...w.pods.values()].map(({ status, ...pod }) => pod), [{
    apiVersion: 'v1', kind: 'Pod', spec: { restartPolicy: 'Never', serviceAccountName: 'upkeep' },
    metadata: { name: 'r-1042', labels: { 'app.kubernetes.io/name': 'task' }, annotations: { 'pavedroads.dev/pave': 'http://10.43.0.7:8080' } },
  }])
  assert.deepEqual(w.lines, ['info: r-1042 begins, for upkeep'], 'a second look changes nothing')
})

test('Without room for one more, a task waits', async () => {
  const w = world([task('r-1'), task('r-2'), task('r-3')])
  await w.look()
  assert.deepEqual([...w.pods.keys()], ['r-1', 'r-2'], 'the oldest first, and never more than two')
  w.end('r-1', 'Succeeded'); w.tasks = [task('r-2'), task('r-3')]
  await w.look()
  assert.deepEqual([...w.pods.keys()], ['r-1', 'r-2', 'r-3'], 'one that has ended takes no room')
})

test('A task that is over loses its workspace a minute later, when its last lines have arrived', async () => {
  const w = world([task('r-1')])
  await w.look()
  w.tasks = []
  await w.look(); w.now += MINUTE - 1; await w.look()
  assert.equal(w.pods.size, 1)
  w.now += 1; await w.look()
  assert.equal(w.pods.size, 0)
})

test('A program that ended in the middle starts once more, and never a second time', async () => {
  const began = '2026-12-25T04:00:00Z', w = world([task('r-1')])
  await w.look()
  w.tasks = [task('r-1', { began })]; w.end('r-1')
  await w.look()
  assert.deepEqual([w.pods.get('r-1').status.phase, w.pods.get('r-1').metadata.annotations['pavedroads.dev/again']], ['Running', 'yes'])
  w.end('r-1'); w.now += 60 * MINUTE
  await w.look(); await w.look()
  assert.equal(w.pods.get('r-1').status.phase, 'Failed', 'Pave ends it when its time is over')
  assert.equal(w.lines.filter(line => /starts once more/.test(line)).length, 1)
})

test('Its machine went off, and nothing of the workspace is left: it starts once more as well', async () => {
  const w = world([task('r-1', { began: '2026-12-25T04:00:00Z' })])
  await w.look()
  assert.equal(w.pods.get('r-1').metadata.annotations['pavedroads.dev/again'], 'yes')
})

test('A workspace that was not shut never begins its task, and is tried again after a minute', async () => {
  const w = world([task('r-1')])
  await w.look(); w.end('r-1')
  await w.look()
  assert.equal(w.pods.get('r-1').status.phase, 'Failed')
  w.now += MINUTE; await w.look()
  assert.equal(w.pods.get('r-1').status.phase, 'Running')
})

test('Pave is away: what runs, runs on', async () => {
  const w = world([task('r-1')])
  await w.look(); w.away = true
  await assert.rejects(w.look(), /Pave does not answer/)
  assert.equal(w.pods.size, 1)
})

test('An agent that has no account here, or a name that is none, stops nobody else', async () => {
  const w = world([task('../secrets'), task('r-1', { agent: 'stranger' }), task('r-2', { agent: 'default/x' }), task('r-3')])
  w.refuses = 'stranger'
  await w.look()
  assert.deepEqual([...w.pods.keys()], ['r-3'])
  assert.match(w.lines.join('\n'), /error: Pave named a task that is none: \["\.\.\/secrets"[\s\S]*error: r-1 did not begin: there is no such account/)
})

async function listen(t: TestContext, answer: RequestListener) {
  const server = createServer(answer)
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.close(); server.closeAllConnections() })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

test('The program itself: it asks Pave with its own pass, and starts what the cluster keeps as the one form', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'agents-place-')), asked: string[] = []
  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(join(folder, 'pave'), 'pass for Pave\n'); writeFileSync(join(folder, 'cluster'), 'pass for the cluster\n')
  const pave = await listen(t, (request, response) => { asked.push(`${request.headers.authorization} ${request.url}`); response.end(JSON.stringify({ tasks: [task('r-7')] })) })
  let made: any
  const cluster = await listen(t, async (request, response) => {
    let text = ''
    for await (const part of request.setEncoding('utf8')) text += part
    asked.push(`${request.headers.authorization} ${request.method} ${request.url}`)
    if (request.method === 'POST') { made = JSON.parse(text); return response.end('{}') }
    response.end(JSON.stringify(request.url!.endsWith('/podtemplates/task') ? { template: { metadata: { labels: { a: 'b' } }, spec: { restartPolicy: 'Never' } } } : { items: made ? [made] : [] }))
  })
  const port = new URL(pave).port, child = spawn(process.execPath, [join(import.meta.dirname, '../main.ts')], {
    env: { PAVE: `http://localhost:${port}`, MODEL: `http://localhost:${port}`, SHUT: 'the database of Pave=localhost:5432, a page on the internet=1.1.1.1:443', KUBERNETES: cluster, PASS_FILE: join(folder, 'cluster'), PAVE_PASS_FILE: join(folder, 'pave'), EVERY_MS: '50' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  let said = ''
  child.stdout.setEncoding('utf8').on('data', part => { said += part })
  while (!/r-7 begins/.test(said) && child.exitCode === null) await new Promise(done => setTimeout(done, 20))
  assert.equal(asked[0], 'Bearer pass for Pave /v1/tasks')
  assert.ok(asked.includes('Bearer pass for the cluster POST /api/v1/namespaces/agent-tasks/pods'))
  assert.deepEqual([made.metadata.name, made.spec], ['r-7', { restartPolicy: 'Never', serviceAccountName: 'upkeep' }])
  const { 'pavedroads.dev/name-server': server, ...rest } = made.metadata.annotations
  assert.ok(server)
  assert.deepEqual(rest, { 'pavedroads.dev/pave': `http://127.0.0.1:${port}`, 'pavedroads.dev/model': `http://127.0.0.1:${port}`, 'pavedroads.dev/shut': 'the database of Pave=127.0.0.1:5432, a page on the internet=1.1.1.1:443' })
})
