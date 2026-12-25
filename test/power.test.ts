// The service that gives files back, on two boxes that this test plays: a node of a cluster, and a store that holds no pods.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { root } from './files.ts'

const MiB = 1 << 20

test('a node never stands at its hard limit: Linux gives files back 32 MiB before', async t => {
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
  assert.equal(high('docker-node.scope'), String(5600 * MiB))
  assert.equal(high('docker-store.scope'), 'max', 'a box without pods is not ours')
  assert.equal(high('docker-free.scope'), 'max', 'without a hard limit there is nothing to stay below')
})

test('A cluster is nearly full: its nodes get their new size while they run, and in no second does Kubernetes count more in use than there is', t => {
  const home = mkdtempSync(join(tmpdir(), 'sizes-')), slice = join(home, 'slice'), log = join(home, 'log'), tools = join(home, 'tools')
  t.after(() => rmSync(home, { recursive: true }))
  const cap = (place: string) => Number(new RegExp(`^cap ${place}\\s+(\\d+)`, 'm').exec(readFileSync(join(root, 'sizes.list'), 'utf8'))![1])
  const size = (node: string) => join(home, '.config/k3d', `.${node}`, 'meminfo'), counted = (node: string) => Number(/MemTotal: (\d+) kB/.exec(readFileSync(size(node), 'utf8'))![1]) / 1024
  const nodes = { 'k3d-platform-server-0': [6656, 6055], 'k3d-nonprod-server-0': [5632, 5203], 'k3d-production-server-0': [4352, 2565], 'k3d-production-agent-0': [3072, 1571] }
  mkdirSync(tools)
  for (const [node, [mib, holds]] of Object.entries(nodes)) {
    mkdirSync(join(size(node), '..'), { recursive: true }); writeFileSync(size(node), `MemTotal: ${mib * 1024} kB\nSwapTotal: 0 kB\n`)
    mkdirSync(join(slice, `docker-${node}.scope`), { recursive: true }); writeFileSync(join(slice, `docker-${node}.scope`, 'memory.stat'), `anon ${(holds - 200) * MiB}\nfile ${400 * MiB}\nkernel ${200 * MiB}\n`)
    writeFileSync(join(home, node), String(mib * MiB))
  }
  // A Docker that keeps the limit of each box, and writes down with what Kubernetes counted at the moment of the change.
  writeFileSync(join(tools, 'docker'), `#!/usr/bin/env bash
node="\${@: -1}"
if [ "$1" = inspect ]; then echo "$(cat "${home}/$node") $node"; exit; fi
mib=\${3%m}; echo "$node $(( $(cat "${home}/$node") >> 20 )) $mib $(( $(sed -n 's/^MemTotal: \\([0-9]*\\) kB$/\\1/p' "${home}/.config/k3d/.$node/meminfo") / 1024 ))" >> "${log}"; echo $(( mib << 20 )) > "${home}/$node"
`, { mode: 0o755 })
  const same = Object.keys(nodes).map(node => statSync(size(node)).ino), run = () => spawnSync(join(root, 'power'), ['sizes'], { env: { ...process.env, HOME: home, PATH: `${tools}:${process.env.PATH}`, SLICE: slice, EVERY: '0' }, encoding: 'utf8' })
  const ran = run()
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(Object.keys(nodes).map(counted), ['platform', 'nonprod', 'production-1', 'production-2'].map(cap))
  assert.deepEqual(Object.keys(nodes).map(node => statSync(size(node)).ino), same, 'the node holds on to this very file')
  for (const [node, was, is, count] of readFileSync(log, 'utf8').trim().split('\n').map(line => line.split(' '))) assert.equal(Number(count), Math.max(Number(was), Number(is)), `${node}: Kubernetes counts with the larger of both while the limit changes`)

  writeFileSync(join(slice, 'docker-k3d-production-server-0.scope/memory.stat'), `anon ${3900 * MiB}\nkernel ${100 * MiB}\n`)
  const full = run()
  assert.deepEqual([full.status, /holds 4000 MiB of programs.*Nothing changed there/.test(full.stderr)], [1, true], full.stderr)
})
