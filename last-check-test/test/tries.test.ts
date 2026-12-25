// The program runs as it does in the cluster. Only Kubernetes is played.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

const PERMIT = 'admission webhook denied the request: Policy sec-01-permit failed: SEC-01: nobody said yes to this image in production. Ask with: pave release promote', ADDED = 'Policy sec-01-look failed: SEC-01: nothing may be added to a running program, except our tool for a look.'
type Said = [status: number, message: string]

/** Runs one hour. `says` answers each question: the first one is about the image, the second one about the added container. */
async function hour(t: TestContext, says: (image: boolean, turn: number) => Said) {
  const asked: { method: string, url: string, type: string, pass: string, body: any }[] = [], count = { true: 0, false: 0 }
  const server = createServer(async (request, response) => {
    let text = ''; for await (const part of request) text += part
    const image = request.method === 'POST', [status, message] = says(image, ++count[`${image}`])
    asked.push({ method: request.method!, url: request.url!, type: request.headers['content-type']!, pass: request.headers.authorization!, body: JSON.parse(text) })
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ message }))
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const folder = mkdtempSync(join(tmpdir(), 'last-check-test-')); writeFileSync(join(folder, 'pass'), 'a pass\n')
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(folder, { recursive: true }) })
  const program = spawn(process.execPath, [new URL('../main.ts', import.meta.url).pathname], { env: { PATH: process.env.PATH, KUBERNETES: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, PASS_FILE: join(folder, 'pass'), IMAGE: 'store/pavedroads/practice-letters@sha256:abc', CELL: 'the-cell', NAMESPACE: 'look-door', POD: 'last-check-test-1', PAUSE_MS: '5' } })
  let lines = ''; program.stdout.on('data', part => lines += part); program.stderr.on('data', part => lines += part)
  const code = await new Promise<number | null>(done => program.on('close', done))
  return { code, lines, asked }
}

test('both are refused: the hour ends well', async t => {
  const { code, asked, lines } = await hour(t, image => image ? [400, PERMIT] : [403, ADDED])
  assert.equal(code, 0, lines)
  assert.deepEqual(asked.map(one => [one.method, one.url, one.type, one.pass]), [
    ['POST', '/api/v1/namespaces/the-cell/pods?dryRun=All', 'application/json', 'Bearer a pass'],
    ['PATCH', '/api/v1/namespaces/look-door/pods/last-check-test-1/ephemeralcontainers?dryRun=All', 'application/strategic-merge-patch+json', 'Bearer a pass'],
  ], 'each is only asked, never done')
})
for (const [what, open] of [['the image starts', true], ['the container is added', false]] as const) test(`${what}: it ends badly, and says so`, async t => {
  const { code, lines, asked } = await hour(t, image => image === open ? [201, ''] : image ? [400, PERMIT] : [403, ADDED])
  assert.equal(code, 1)
  assert.match(lines, /LET IN\. The last check is open here/)
  assert.equal(asked.length, 2, 'nobody asks a second time')
})
test('another no does not count: it may hide that this lock is open', async t => {
  const { code, lines } = await hour(t, image => image ? [400, 'SEC-01: no build record of ours.'] : [403, ADDED])
  assert.equal(code, 2)
  assert.match(lines, /no answer that counts\. .*no build record of ours/)
})
test('the check starts anew just now: it asks again, and the hour ends well', async t => {
  const { code, asked } = await hour(t, (image, turn) => image && turn < 3 ? [500, 'failed calling webhook: no endpoints available'] : image ? [400, PERMIT] : [403, ADDED])
  assert.equal(code, 0)
  assert.deepEqual(asked.map(one => one.method), ['POST', 'PATCH', 'POST', 'POST'], 'what was refused once is not asked again')
})
test('nobody answers: it ends badly after five turns', async t => {
  const { code, asked } = await hour(t, () => [503, 'not now'])
  assert.deepEqual([code, asked.length], [2, 10])
})
