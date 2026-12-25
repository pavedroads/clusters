// The service that gives files back, on two boxes that this test plays: a node of a cluster, and a store that holds no pods.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { root } from './files.ts'

const MiB = 1 << 20

test('a node never stands at its hard limit: Linux gives files back 100 MiB before', async t => {
  const slice = mkdtempSync(join(tmpdir(), 'power-')), high = (box: string) => readFileSync(join(slice, box, 'memory.high'), 'utf8').trim()
  t.after(() => rmSync(slice, { recursive: true }))
  const box = (name: string, max: string, pods: boolean) => {
    mkdirSync(join(slice, name, ...(pods ? ['kubepods'] : [])), { recursive: true })
    // As nonprod stood at 04:25 on 25 December 2026, when the permit of a database was refused.
    for (const [file, text] of Object.entries({ 'memory.max': max, 'memory.high': 'max', 'memory.current': String(5629 * MiB), 'memory.stat': `anon ${3626 * MiB}\nactive_file ${383 * MiB}\ninactive_file ${877 * MiB}\n` })) writeFileSync(join(slice, name, file), `${text}\n`)
  }
  box('docker-node.scope', String(5632 * MiB), true); box('docker-store.scope', String(256 * MiB), false); box('docker-free.scope', 'max', true)
  const service = spawn(join(root, 'power'), ['files'], { env: { ...process.env, SLICE: slice, EVERY: '0.05' }, stdio: 'ignore', detached: true })
  t.after(() => { try { process.kill(-service.pid!) } catch { /* it has ended */ } })
  for (let i = 0; i < 100 && high('docker-node.scope') === 'max'; i++) await new Promise(done => setTimeout(done, 100))
  assert.equal(high('docker-node.scope'), String(5532 * MiB))
  assert.equal(high('docker-store.scope'), 'max', 'a box without pods is not ours')
  assert.equal(high('docker-free.scope'), 'max', 'without a hard limit there is nothing to stay below')
})
