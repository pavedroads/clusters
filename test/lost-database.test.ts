// The day on which a database is lost, seen without a cluster: kubectl and the store of files are played. What a real one answered stands in copies/README.md.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { files, root } from './files.ts'

const OLD = '7723074450548822042', NEW = '7723117541929201690', FIRST = '0000000100000000'
let folder = '', here = ''

/** Kubernetes with a few objects, in one file. It knows the calls of copies/back and no other. */
const KUBECTL = `#!/usr/bin/env node
const { appendFileSync, readFileSync, renameSync, writeFileSync } = require('node:fs'), { parseAllDocuments } = require('${root}node_modules/yaml')
const [, cluster, ...rest] = process.argv.slice(2), before = readFileSync('state.json', 'utf8'), state = JSON.parse(before), space = rest[0] === '-n' ? rest.splice(0, 2)[1] : '', said = rest.join(' '), [verb, what = '', name = ''] = rest
const file = rest[rest.indexOf('-f') + 1], given = () => parseAllDocuments(readFileSync(file === '-' ? 0 : file, 'utf8')).map(one => one.toJS()).flatMap(one => one?.items ?? one ?? []), end = (text = '', code = 0) => { keep(JSON.stringify(state)); process.stdout.write(text); process.exit(code) }
// Two of these run at once in "create --dry-run | apply". So the file is there whole at any moment, and only whoever changes something writes it.
const keep = now => { if (now !== before) { writeFileSync('state.json.new', now); renameSync('state.json.new', 'state.json') } }
const note = more => appendFileSync('calls', [cluster, space, said, more].filter(Boolean).join(' ') + '\\n'), db = kind => state.items.find(one => one.kind === kind && one.metadata.namespace === space)
if (state.silent) end('', 1)
if (said.includes('--dry-run=client')) end(given().map(one => JSON.stringify(one)).join('\\n'))
if (said.includes('--dry-run=server')) end(state.held ? 'No empty one may take its place: it is being brought back' : 'created', state.held ? 1 : 0)
if (verb === 'get' && what === 'clusters.postgresql.cnpg.io,pvc,pods') end(JSON.stringify({ items: state.items.filter(one => one.metadata.namespace === space) }))
if (verb === 'get' && said.endsWith('--ignore-not-found')) end(db('Cluster') ? 'cluster/' + name : '')
if (verb === 'get' && what === 'deployments') end(JSON.stringify({ items: [{ metadata: { name: 'reads-the-password' }, spec: { template: { spec: { containers: [{ env: [{ valueFrom: { secretKeyRef: { name: 'pave-db-app' } } }] }] } } } }, { metadata: { name: 'does-not' }, spec: { template: { spec: { containers: [] } } } }] }))
if (verb === 'get') end(said.includes('.status.phase') ? state.phase ?? 'completed' : 'pave-db-1')
if (verb === 'exec') end(said.includes('query_to_xml') ? 'public.entries 769\\n' : OLD)
if (verb === 'create' || verb === 'apply') {
  const all = given(); note(all.map(one => one.kind).join(' '))
  if (state.taken && verb === 'create' && all[0].kind === 'Cluster') end('AlreadyExists', 1)
  for (const one of all) { appendFileSync('made', JSON.stringify(one) + '\\n'); if (one.kind === 'ValidatingAdmissionPolicyBinding') state.held = true; if (one.kind === 'Cluster' && verb === 'create') { one.status = { systemID: '${OLD}' }; state.items.push(one) } }
  end(said.includes('-o name') ? 'backup.postgresql.cnpg.io/one' : '')
}
if (verb === 'wait') end('', what === 'pvc' || db('Cluster') ? 0 : 1)
note()
if (verb === 'delete' && what.startsWith('clusters.')) state.items = state.items.filter(one => one.metadata.namespace !== space)
if (verb === 'delete' && what.startsWith('validating')) state.held = false
end()
`
/** The store of files, two names a page. */
const CURL = `#!/usr/bin/env node
const { existsSync, readdirSync, readFileSync } = require('node:fs'), url = new URL(process.argv.find(one => one.startsWith('http://127.0.0.1:8333')))
if (existsSync('store-is-silent')) process.exit(7)
const [, bucket, ...rest] = url.pathname.split('/'), key = rest.join('/')
if (key) { process.stdout.write(readFileSync('store/' + bucket + '/' + key)); process.exit(0) }
const at = url.searchParams, prefix = at.get('prefix') ?? '', all = existsSync('store/' + bucket) ? readdirSync('store/' + bucket, { recursive: true, withFileTypes: true }).filter(one => one.isFile()).map(one => (one.parentPath + '/' + one.name).slice(('store/' + bucket + '/').length)).filter(one => one.startsWith(prefix)).sort() : []
if (at.has('delimiter')) for (const one of new Set(all.map(one => prefix + one.slice(prefix.length).split('/')[0] + '/'))) console.log('<CommonPrefixes><Prefix>' + one + '</Prefix></CommonPrefixes>')
else process.stdout.write(all.filter(one => one > (at.get('start-after') ?? '')).slice(0, 2).map(one => '<Contents><Key>' + one + '</Key><LastModified>2026-12-25T05:' + (one.includes('/base/') ? '30' : 40 + parseInt(one.slice(-5, -3), 16)) + ':00.000Z</LastModified></Contents>').join(''))
`
const write = (path: string, text: string) => { mkdirSync(dirname(join(here, path)), { recursive: true }); writeFileSync(join(here, path), text) }
const info = (id: string, status = 'DONE') => `backup_label=None\nbegin_wal=${FIRST}00000003\nend_time=2026-12-25 05:30:00.128393+00:00\nstatus=${status}\nsystemid=${id}\n`
/** What stands in the cluster under the name pave-db. */
const stands = (...items: object[]) => write('state.json', JSON.stringify({ items }))
const cluster = (systemID?: string) => ({ apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster', metadata: { name: 'pave-db', namespace: 'pave', creationTimestamp: '2026-12-25T06:00:00Z' }, spec: { bootstrap: { initdb: { database: 'app', owner: 'app' } } }, status: { ...(systemID ? { systemID } : {}) } })
const disk = { kind: 'PersistentVolumeClaim', metadata: { name: 'pave-db-1', namespace: 'pave', labels: { 'cnpg.io/cluster': 'pave-db' } } }
const pod = (ready: string) => ({ kind: 'Pod', metadata: { name: 'pave-db-1', namespace: 'pave', labels: { 'cnpg.io/cluster': 'pave-db', 'cnpg.io/instanceRole': 'primary' } }, status: { conditions: [{ type: 'Ready', status: ready }] } })

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lost-')); here = join(folder, 'repository')
  for (const file of files) if (/^(copies\/|lib\.sh|settings\.env|stores\/images\.list|programs\/pave-db\.yaml|rules\/\w+\.json|sign-in\/.*\.yaml)/.test(file.path)) cpSync(join(root, file.path), join(here, file.path))
  write('lib.sh', readFileSync(join(here, 'lib.sh'), 'utf8').replace('export PATH=/srv/tools:$PATH', 'export PATH=$PATH'))
  write('secrets/files/admin', 'word')
  for (const [name, text] of [['kubectl', KUBECTL], ['curl', CURL]] as const) { write(`bin/${name}`, text); chmodSync(join(here, 'bin', name), 0o755) }
  write('store/copies-platform/pave/pave-db/base/20261225T043000/backup.info', info(OLD))
  write('store/copies-platform/pave/pave-db/base/20261225T060000/backup.info', info(OLD, 'FAILED'))
  for (const n of [2, 3, 4, 5, 6]) write(`store/copies-platform/pave/pave-db/wals/${FIRST}/${FIRST}0000000${n}.gz`, '')
  write('store/copies-platform/records/R-1/000001.json', '{}')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const run = (script: string) => { const { status, stdout, stderr } = spawnSync('bash', ['-c', script], { cwd: here, encoding: 'utf8', env: { PATH: `${here}/bin:${process.env.PATH}`, HOME: folder, TMPDIR: folder, CLUSTERS_SECRETS: join(here, 'secrets') } }); return { status, said: stdout + stderr } }
const read = (name: string) => existsSync(join(here, name)) ? readFileSync(join(here, name), 'utf8') : ''
const back = (words = '') => run(`copies/back ${words}`), PAVE = 'platform pave pave-db'
const nothing = () => assert.equal(read('calls'), '', 'something was changed')

test('a database that lives is never touched, whatever somebody types', () => {
  stands(cluster(OLD), disk, pod('True'))
  assert.match(back().said, /^lives   platform pave pave-db   newest copy: 25 Dec 05:46:00 UTC$/m)
  for (const words of ['now', 'now instead']) { const { status, said } = back(`${PAVE} ${words}`); assert.equal(status, 1); assert.match(said, /pave-db lives.*nothing was changed/) }
  assert.equal(back(PAVE).status, 0)
  nothing()
})

test('a database that is silent is not lost while its disk is there, and nobody takes the disk away', () => {
  stands(cluster(OLD), disk, pod('False'))
  assert.match(back().said, /^SILENT  copies\/back platform pave pave-db/m)
  const { status, said } = back(`${PAVE} now instead`)
  assert.equal(status, 1); assert.match(said, /its disk is still there. So it is not lost/)
  stands(cluster(), disk)
  assert.match(back(`${PAVE} now instead`).said, /just starting.*Ask me again in a minute/)
  nothing()
})

test('it is lost: first it says from which minute on, and only "now" brings it back, in its old name and in its old copies', () => {
  stands()
  assert.match(back().said, /^LOST    copies\/back platform pave pave-db   the copies reach until 25 Dec 05:46:00 UTC$/m)
  const first = back(PAVE)
  assert.match(first.said, /What was written after 25 Dec 05:46:00 UTC is lost\.[^]*copies\/back platform pave pave-db now\n$/)
  nothing()
  const { status, said } = back(`${PAVE} now`)
  assert.equal(status, 0, said)
  assert.match(said, /public\.entries 769[^]*A new whole copy is there/)
  const made = read('made').trim().split('\n').map(line => JSON.parse(line)), [it, ...more] = made.filter(one => one.kind === 'Cluster')
  assert.deepEqual(it.spec.bootstrap, { recovery: { source: 'copies', database: 'app', owner: 'app' } })
  assert.deepEqual(it.spec.externalClusters[0].plugin.parameters, { barmanObjectName: 'pave-db', serverName: 'pave-db' })
  assert.equal(it.metadata.annotations['cnpg.io/skipEmptyWalArchiveCheck'], 'enabled', 'it alone may go on in a place that is not empty')
  const calls = read('calls').trim().split('\n').map(line => line.replace(/^k3d-platform (pave )?/, ''))
  assert.match(calls[0]!, /^apply (?!.*(Cluster|ScheduledBackup))/, 'its walls and its way to the store come first')
  assert.match(calls[1]!, /^create -f - Cluster$/, '"create" fails when somebody made one meanwhile. "apply" would write over it')
  assert.match(calls[2]!, /^patch .*"\/spec\/bootstrap","value":\{"initdb".*"remove","path":"\/spec\/externalClusters"/, 'then it is as its file says, and the next ./up has nothing to change')
  assert.deepEqual(calls.slice(3).map(call => call.split(' ').slice(0, 2).join(' ')), ['rollout restart', 'create -f', 'apply --server-side'])
  assert.ok(calls[3]!.endsWith('deployment/reads-the-password'))
  assert.equal(more.length, 1, 'and its file once more, for the clock of its copies')
})

test('a new one in its place goes only when somebody has seen what is in it, and says so', () => {
  stands(cluster(NEW), disk, pod('True'))
  assert.match(back().said, /^NEW     copies\/back platform pave pave-db/m)
  assert.match(back(PAVE).said, /It is not the one of these copies\. This is in it:\n  public\.entries 769[^]*now instead\n$/)
  assert.equal(back(`${PAVE} now`).status, 1)
  nothing()
  assert.equal(back(`${PAVE} now instead`).status, 0)
  assert.match(read('calls'), /delete clusters\.postgresql\.cnpg\.io\/pave-db[^]*create -f - Cluster/)
})

test('the database of an app: no empty one gets in between, and the place is free again afterwards, also when it fails', () => {
  rmSync(join(here, 'programs/pave-db.yaml'))      // no file of ours, so OpenRiti makes it
  stands({ ...cluster(NEW), spec: { bootstrap: { initdb: { database: 'app', owner: 'app' } }, plugins: [{ name: 'barman-cloud.cloudnative-pg.io', parameters: { barmanObjectName: 'pave-db' } }] } }, disk, pod('True'))
  const { status, said } = back(`${PAVE} now instead`)
  assert.equal(status, 0, said)
  const calls = read('calls'), order = ['apply -f - ValidatingAdmissionPolicy', 'delete clusters.', 'create -f - Cluster', 'delete validatingadmissionpolicybinding'].map(call => calls.indexOf(call))
  assert.ok(order.every((at, n) => at >= 0 && (n === 0 || at > order[n - 1]!)), calls)
  const rule = read('made').split('\n').filter(Boolean).map(line => JSON.parse(line)).find(one => one.kind === 'ValidatingAdmissionPolicy').spec
  write('state.json', JSON.stringify({ ...JSON.parse(read('state.json')), items: [{ ...cluster(NEW), spec: { bootstrap: { initdb: {} }, plugins: [{ name: 'barman-cloud.cloudnative-pg.io', parameters: { barmanObjectName: 'pave-db' } }] } }, disk, pod('True')], taken: true }))
  assert.notEqual(back(`${PAVE} now instead`).status, 0, 'somebody was quicker')
  assert.equal(JSON.parse(read('state.json')).held, false)
  assert.deepEqual([rule.matchConstraints.namespaceSelector.matchLabels, rule.matchConstraints.resourceRules[0].operations], [{ 'kubernetes.io/metadata.name': 'pave' }, ['CREATE']], 'only in this place, and only what is new')
})

test('when the store or the cluster is silent, nobody can say what is lost, and nothing happens', () => {
  stands(); write('store-is-silent', '')
  for (const words of ['', PAVE, `${PAVE} now`]) { const { status, said } = back(words); assert.equal(status, 1, said); assert.match(said, /The store of files does not answer.*Nothing was changed/) }
  rmSync(join(here, 'store-is-silent')); write('state.json', JSON.stringify({ items: [], silent: true }))
  const { status, said } = back(`${PAVE} now`)
  assert.equal(status, 1); assert.match(said, /The cluster platform does not answer.*Nothing was changed/)
  nothing()
})

test('after a hole in the copies nothing comes back, and the command says so before it begins', () => {
  stands(); rmSync(join(here, `store/copies-platform/pave/pave-db/wals/${FIRST}/${FIRST}00000005.gz`))
  assert.match(back(PAVE).said, /every change until 25 Dec 05:44:00 UTC is there\. After that a file is missing \(000000010000000000000006\)[^]*What was written after 25 Dec 05:44:00 UTC is lost/)
})

test('"copies/now" makes one whole copy, and says so only when it is there', () => {
  stands(cluster(OLD), disk, pod('True'))
  assert.match(run(`copies/now ${PAVE}`).said, /^A whole copy of pave-db is there/)
  assert.match(read('calls'), /^k3d-platform pave create -f - -o name Backup\n$/)
  write('state.json', JSON.stringify({ items: [], phase: 'failed' }))
  const { status, said } = run(`copies/now ${PAVE}`)
  assert.equal(status, 1); assert.match(said, /did not end well/); assert.doesNotMatch(said, /is there/)
})

test('"./up" brings a lost database back and never makes an empty one in its place. One that never had a copy is made new', () => {
  const first = () => run('. ./lib.sh; . copies/lib.sh; back_first platform programs/pave-db.yaml; echo "goes on"')
  stands()
  assert.match(first().said, /pave-db is lost[^]*A new whole copy is there[^]*goes on/)
  rmSync(join(here, 'calls')); assert.match(first().said, /^goes on$/m); nothing()      // it stands, so nothing is asked
  stands(); write('store-is-silent', '')
  assert.doesNotMatch(first().said, /goes on/, 'rather no database than an empty one that nobody notices')
  rmSync(join(here, 'store-is-silent')); rmSync(join(here, 'store/copies-platform/pave'), { recursive: true })
  assert.match(first().said, /no whole copy[^]*goes on/)
  nothing()
})
