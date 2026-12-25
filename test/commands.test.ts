// What the commands do to a machine, seen without one: kubectl, helm, docker, k3d and sudo are played by small scripts that write down how they were called.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { files, objects, root } from './files.ts'

let folder = '', here = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'played-')); here = join(folder, 'repository')
  for (const file of files) cpSync(join(root, file.path), join(here, file.path), { recursive: true })
  for (const name of ['bin', 'home', 'secrets/store', 'files', 'signed']) mkdirSync(join(folder, name), { recursive: true })
  writeFileSync(join(folder, 'secrets/store/ca.crt'), 'one CA')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

/** A program that is played: it writes its call into "calls" and then does what the script says. */
const play = (name: string, script = '') => { const file = join(folder, 'bin', name); writeFileSync(file, `#!/bin/bash\necho "${name} $*" >> "${folder}/calls"\n${script}\n`); chmodSync(file, 0o755) }
const calls = () => existsSync(join(folder, 'calls')) ? readFileSync(join(folder, 'calls'), 'utf8') : ''
const env = () => ({ PATH: `${folder}/bin:${process.env.PATH}`, HOME: join(folder, 'home'), TMPDIR: folder, CLUSTERS_SECRETS: join(folder, 'secrets'), COPIES: join(folder, 'files'), SIGNED_STORE: join(folder, 'signed'), PAVEDROADS_HOME: join(folder, 'home/pavedroads') })
/** lib.sh puts the folder of the real machine first. Here the played programs come first. */
const bash = (script: string, more: Record<string, string> = {}) => {
  const lib = join(here, 'lib.sh'); writeFileSync(lib, readFileSync(lib, 'utf8').replace('export PATH=/srv/tools:$PATH', 'export PATH=$PATH'))
  const { status, stdout, stderr } = spawnSync('bash', ['-c', script], { cwd: here, encoding: 'utf8', env: { ...env(), ...more } })
  return { status, said: stdout + stderr }
}

test('"rules/up try" never opens a check that is on', () => {
  play('docker', 'for a; do case $a in *:/out) out=${a%:/out} ;; esac; done; for c in platform nonprod production; do case "$*" in *"/rules/$c.json"*) mkdir -p "$out/$c"; echo "validationActions: [Deny]" > "$out/$c/a.yaml" ;; esac; done')
  play('curl', 'exit 1')
  play('kubectl', 'case "$*" in *k3d-production*" get "*) echo \'{"items":[{"spec":{"validationActions":["Deny"]}}]}\' ;; *" get "*) echo \'{"items":[{"spec":{"validationActions":["Warn"]}}]}\' ;; esac')
  const { status, said } = bash('rules/up try')
  assert.equal(status, 1, said)
  assert.match(said, /The last check is on in production.*Nothing was changed.*rules\/up off production/)
  assert.doesNotMatch(calls(), /kubectl .*(apply|delete)/, 'no cluster was changed, not even the first one')
})

test('the last check refuses only after a look at everything that runs', () => {
  play('docker', 'for a; do case $a in *:/out) out=${a%:/out} ;; esac; done; for c in platform nonprod production; do case "$*" in *"/rules/$c.json"*) mkdir -p "$out/$c"; echo "validationActions: [Deny]" > "$out/$c/a.yaml" ;; esac; done')
  play('curl', 'exit 1'); play('helm', 'echo "[]"')
  play('kubectl', `for last; do :; done; case "$*" in *" apply "*) cat "$last"/*.yaml >> "${folder}/applied" ;; *"get pods"*) echo '{"items":[{"metadata":{"name":"keycloak","namespace":"sign-in"},"spec":{}}]}' ;; *"dry-run=server"*) cat > /dev/null; echo "Warning: SEC-01: this image is not on the list" >&2 ;; esac`)
  const { status, said } = bash('rules/up rules')
  assert.equal(status, 1, said)
  assert.match(said, /sign-in\/again-keycloak[\s\S]*was not switched on/)
  assert.equal(readFileSync(join(folder, 'applied'), 'utf8'), 'validationActions: [Warn]\n'.repeat(3), 'the rules warn, and none refuses')
})

test('a room that is full is no refusal of the last check, and a refusal in a full room still counts', () => {
  play('helm', 'echo "[]"')
  const full = 'echo \'Error from server (Forbidden): error when creating "STDIN": pods "again-r-1" is forbidden: exceeded quota: two-at-once, requested: pods=1, used: pods=2, limited: pods=2\' >&2; exit 1'
  const look = (says: string) => {
    play('kubectl', `case "$*" in *"get pods"*) echo '{"items":[{"metadata":{"name":"r-1","namespace":"agent-tasks"},"spec":{}}]}' ;; *"dry-run=server"*) cat > /dev/null; ${says} ;; esac`)
    return bash('rules/would-start.sh k3d-platform')
  }
  assert.match(look(full).said, /1 pods that run .* 0 would be refused/)
  assert.match(look(`echo "Warning: SEC-01: no build record of ours." >&2; ${full}`).said, /agent-tasks\/again-r-1[\s\S]* 1 would be refused/)
  assert.match(look('echo "Error from server (Forbidden): pods is forbidden: violates PodSecurity" >&2; exit 1').said, /agent-tasks\/again-r-1[\s\S]* 1 would be refused/)
})

test('"rules/up on nonprod" switches on one cluster, after a look at it, and leaves the other two alone', () => {
  play('docker', 'for a; do case $a in *:/out) out=${a%:/out} ;; esac; done; for c in platform nonprod production; do case "$*" in *"/rules/$c.json"*) mkdir -p "$out/$c"; echo "validationActions: [Deny]" > "$out/$c/a.yaml" ;; esac; done')
  play('curl', 'exit 1'); play('helm', 'echo "[]"')
  const kubectl = (says: string): void => play('kubectl', `for last; do :; done; case "$*" in *" apply "*) cat "$last"/*.yaml >> "${folder}/applied" ;; *"get pods"*) echo '{"items":[{"metadata":{"name":"keycloak","namespace":"sign-in"},"spec":{}}]}' ;; *"dry-run=server"*) cat > /dev/null; ${says} ;; *"dry-run=client"*) cat > /dev/null; echo '{"metadata":{"name":"a-file-of-ours","namespace":"sign-in"},"spec":{"template":{"spec":{"containers":[]}}}}' ;; esac`)
  kubectl('echo "Warning: SEC-01: this image is not on the list" >&2')
  const no = bash('rules/up on nonprod')
  assert.equal(no.status, 1, no.said)
  assert.equal(readFileSync(join(folder, 'applied'), 'utf8'), 'validationActions: [Warn]\n', 'something would not start again, so it only warns')
  rmSync(join(folder, 'applied')); kubectl(':')
  const yes = bash('rules/up on nonprod')
  assert.equal(yes.status, 0, yes.said)
  assert.match(yes.said, /nonprod refuses from now on/)
  assert.equal(readFileSync(join(folder, 'applied'), 'utf8'), 'validationActions: [Warn]\nvalidationActions: [Deny]\n')
  assert.doesNotMatch(calls(), /kubectl .*k3d-(platform|production)/)
  assert.notEqual(bash('rules/up on').status, 0, 'without a name nothing happens')
  assert.notEqual(bash('rules/up on everywhere').status, 0)
  assert.equal(readFileSync(join(folder, 'applied'), 'utf8').split('\n').length, 3)
})

test('where the check is on, "rules/up" hands over what runs there now. Where it is off, whatever runs gets onto no list', () => {
  play('docker', `for a; do case $a in *:/out) out=\${a%:/out} ;; *:/trust:ro) trust=\${a%:/trust:ro} ;; esac; done; cat "$trust/running.txt" >> "${folder}/handed"; mkdir -p "$out/nonprod"; echo "validationActions: [Deny]" > "$out/nonprod/a.yaml"`)
  play('curl', 'exit 1'); play('helm', 'echo "[]"')
  const kubectl = (stands: string): void => play('kubectl', `case "$*" in *"get pods"*) echo '{"items":[{"metadata":{"name":"a","namespace":"outward"},"spec":{"containers":[{"image":"the-older-one"}]}}]}' ;; *" get "*) echo '{"items":[{"spec":{"validationActions":["${stands}"]}}]}' ;; *"dry-run"*) cat > /dev/null ;; esac`)
  kubectl('Deny'); bash('rules/up on nonprod')
  assert.equal(readFileSync(join(folder, 'handed'), 'utf8'), 'outward the-older-one\n')
  rmSync(join(folder, 'handed')); kubectl('Warn'); bash('rules/up on nonprod')
  assert.equal(readFileSync(join(folder, 'handed'), 'utf8'), '')
})

test('"./down" keeps the data, says what is lost, and takes the data only for a word', () => {
  for (const name of ['docker', 'k3d', 'systemctl']) play(name)
  play('sudo', 'case "$1" in rm) shift; for a; do case "$a" in /etc/*|-*) ;; *) rm -rf "$a" ;; esac; done ;; esac')
  const first = bash('./down')
  assert.equal(first.status, 0, first.said)
  assert.match(first.said, /goes now: the values in OpenBao/)
  assert.match(first.said, /The data is still here/)
  for (const kept of ['secrets/store/ca.crt', 'files', 'signed']) assert.ok(existsSync(join(folder, kept)), kept)
  assert.equal(bash('./down --everything').status, 3, 'a word it does not know takes nothing')
  const second = bash('./down --with-data')
  assert.equal(second.status, 0, second.said)
  for (const gone of ['secrets', 'files', 'signed']) assert.ok(!existsSync(join(folder, gone)), gone)
})

test('a second "up" waits outside while the first one works, and hears who is at it', async () => {
  const first = spawn('bash', ['-c', '. ./lib.sh; alone up; echo works; sleep 20'], { cwd: here, env: env(), detached: true })
  await new Promise<void>(done => first.stdout.once('data', () => done()))
  const second = bash('. ./lib.sh; alone up; echo works too')
  process.kill(-first.pid!); assert.equal(second.status, 4)
  assert.match(second.said, /^Somebody else is at work here: .*since \d\d:\d\d:\d\d\. Nothing was changed/)
  assert.match(bash('. ./lib.sh; alone up; bash -c ". ./lib.sh; alone up; echo both"').said, /both/, 'a step may call a script of ours')
})

test('a chart is brought again when a file that goes into it has changed', () => {
  mkdirSync(join(here, 'charts')); writeFileSync(join(here, 'charts/x-1.tgz'), 'x')
  writeFileSync(join(here, 'charts.list'), `x from 1 ${spawnSync('sha256sum', [join(here, 'charts/x-1.tgz')], { encoding: 'utf8' }).stdout.split(' ')[0]}\n`)
  play('helm', `case "$*" in *history*) cat "${folder}/state" 2>/dev/null ;; *upgrade*) while [ "$1" != --description ]; do shift; done; echo "[{\\"status\\":\\"deployed\\",\\"description\\":\\"$2\\"}]" > "${folder}/state" ;; esac`)
  const install = '. ./lib.sh; chart platform x x x --set-file "ca.data=$CLUSTERS_SECRETS/store/ca.crt"'
  assert.match(bash(install).said, /x 1 is in/)
  assert.match(bash(install).said, /is as it should be/)
  writeFileSync(join(folder, 'secrets/store/ca.crt'), 'another CA')
  assert.match(bash(install).said, /x 1 is in/, 'Kyverno has to learn the new CA of our store')
})

test('an image that our store has by name only is fetched again, and one that did not arrive is never called there', () => {
  // As on 25 December 2026: the line needed 84 seconds for one large piece, the store waits 60, and then the maker's name lay there with nothing behind it.
  const machines = '{"mediaType":"application/vnd.oci.image.index.v1+json"}', digest = `sha256:${createHash('sha256').update(machines).digest('hex')}`, fill = `stores/fill "${folder}/one.list"`
  writeFileSync(join(folder, 'machines'), machines); writeFileSync(join(folder, 'one.list'), `docker.io/a/b:1 ${digest}\n`)
  play('docker'); play('curl')
  const line = (push: string) => play('crane', `case "$*" in digest*) echo ${digest} ;; "manifest --insecure --platform"*) [ -e "${folder}/arrived" ] ;; manifest*) cat "${folder}/machines" ;; push*) ${push} ;; esac`)
  line('echo "connection reset by peer" >&2; exit 1')
  const first = bash(fill)
  assert.notEqual(first.status, 0, first.said)
  assert.match(first.said, /connection reset by peer\ndocker\.io\/a\/b:1 could not be brought/)
  assert.doesNotMatch(first.said, /is in our store|has every image/)
  line(`touch "${folder}/arrived"`)
  const second = bash(fill)
  assert.equal(second.status, 0, second.said)
  assert.match(second.said, /docker\.io\/a\/b:1 is in our store/)
  assert.match(calls(), /crane pull --platform linux\/amd64 .*\ncrane push /, 'onto the disk first')
  assert.match(bash(fill).said, /our store has every image/)
})

const machine = () => { play('docker', 'case "$*" in *"entrypoint test"*) [ -e "$PAVEDROADS_HOME/has-key" ] ;; *"ps -q"*) exit 1 ;; esac'); play('curl', 'exit 1'); play('stat', 'echo 1'); play('ssh', 'cat > /dev/null') }

test('"machine up" on a new computer says at once which key is missing, and how to make it', () => {
  machine()
  const { status, said } = bash('machine/machine up')
  assert.equal(status, 2, said)
  assert.match(said, /needs a key first[\s\S]*owner\.pub[\s\S]*machine\/machine key init/)
  assert.doesNotMatch(calls(), /compose/, 'nothing was started')
})

test('"machine up" needs no public key of anybody to begin', () => {
  machine()
  mkdirSync(join(folder, 'home/pavedroads/images'), { recursive: true }); writeFileSync(join(folder, 'home/pavedroads/has-key'), '')
  for (const system of ['debian-13']) writeFileSync(join(folder, `home/pavedroads/images/${system}.qcow2`), '')
  const { status, said } = bash('machine/machine up')
  assert.equal(status, 0, said)
  assert.match(calls(), /compose .*up -d/)
  assert.match(readFileSync(join(here, 'machine/config/clusters.yaml'), 'utf8'), /ssh-ed25519 /, 'its own key is in the first settings')
})

test('"machine bring" copies this repository, and never the folder with the private key', () => {
  machine(); play('rsync')
  assert.equal(bash('machine/machine bring').status, 0)
  assert.match(calls(), /rsync /)
  rmSync(join(folder, 'calls'))
  const home = join(folder, 'home/pavedroads'); cpSync(join(here, 'machine'), join(home, 'machine'), { recursive: true }); writeFileSync(join(home, 'key'), 'private')
  const { status, said } = bash(`"${home}/machine/machine" bring`)
  assert.equal(status, 2, said)
  assert.match(said, /is not the repository "clusters", so nothing was copied/)
  assert.doesNotMatch(calls(), /rsync/)
})

test('in every cluster a dead connection to GitHub is thrown away after its first timeout, also when "./up delivery" runs again', () => {
  play('kubectl'); mkdirSync(join(here, 'flux'), { recursive: true }); writeFileSync(join(here, 'flux/controllers.yaml'), '')
  const { status, said } = bash('. ./lib.sh; . steps/delivery.sh; FLUX_SUM=$(sha256sum < flux/controllers.yaml | cut -d" " -f1); delivery')
  assert.equal(status, 0, said)
  for (const cluster of ['platform', 'nonprod', 'production']) assert.match(calls(), new RegExp(`apply --server-side -f flux/controllers.yaml[\\s\\S]*kubectl --context k3d-${cluster} -n flux-system set env deployment/source-controller GODEBUG=http2client=0`))
})

test('a node of production dies, and the other one still has both entrances and somebody who answers names', () => {
  play('kubectl', `case "$*" in *k3d-production*"get nodes"*) printf 'node/one\\nnode/two\\n' ;; *"get nodes"*) echo node/one ;; *" apply -f -"*) { echo ---; cat; } >> "${folder}/applied-$2" ;; esac`)
  const { status, said } = bash('. ./lib.sh; . steps/base.sh; . steps/names.sh; chart() { :; }; outside() { echo 192.0.2.53; }; for c in nonprod production; do one_base $c; done; names')
  assert.equal(status, 0, said)
  for (const [cluster, copies] of [['nonprod', 1], ['production', 2]] as const) {
    const entrances = objects({ path: cluster, text: readFileSync(join(folder, `applied-k3d-${cluster}`), 'utf8') }).filter(one => one.kind === 'GatewayParameters')
    assert.deepEqual(entrances.map(one => [one.metadata.name, one.spec.kube.deployment.replicas]), [['fixed-ports', copies], ['fixed-ports-staff', copies]])
    // Two copies help only when they stand apart, and Kubernetes counts them by a label of the gateway.
    assert.deepEqual(entrances.map(one => one.spec.kube.podTemplate.topologySpreadConstraints.map((it: any) => [it.topologyKey, it.labelSelector.matchLabels['gateway.networking.k8s.io/gateway-name']])), [[['kubernetes.io/hostname', 'gateway-default']], [['kubernetes.io/hostname', 'gateway-staff']]])
    assert.match(calls(), new RegExp(`k3d-${cluster} -n kube-system scale deploy/coredns --replicas=${copies}\\n`))
  }
})

test('the sender of figures in each cluster says who it is, shows its pass, and sends what waited over a few lines only', () => {
  play('kubectl', 'case "$*" in *" -f -"*) cat > /dev/null ;; esac')      // it reads what it is given, as the real one does. With nobody reading, whoever writes to it dies now and then, with 141
  const { status, said } = bash('. ./lib.sh; . steps/collect.sh; sender() { :; }; secret() { :; }; chart() { echo "chart $1 $3" >> "$CLUSTERS_SECRETS/../calls"; }; one_network() { :; }; one_collector nonprod; one_collector production')
  assert.equal(status, 0, said)
  for (const cluster of ['nonprod', 'production']) {
    const patches = [...calls().matchAll(new RegExp(`^kubectl --context k3d-${cluster} -n \\S+ patch prometheusagent openriti-prometheus-agent --type json -p (.*)$`, 'gm'))].map(one => Object.fromEntries(JSON.parse(one[1]!).map((it: any) => [it.path, it.value])))
    assert.equal(patches.length, 1)
    assert.deepEqual(patches[0]['/spec/externalLabels'], { cluster })
    assert.deepEqual(Object.keys(patches[0]['/spec/remoteWrite/0/basicAuth']), ['username', 'password'])
    // Each line takes about 10 MiB more, and the sender has 60 to spare. With 41 and 63 lines it died when the platform came back.
    assert.equal(patches[0]['/spec/remoteWrite/0/queueConfig/maxShards'], 2)
    // It has 256 MiB. With 230 of them full of figures there was 1 left for its own program, and it answered nobody in time.
    assert.deepEqual(patches[0]['/spec/additionalArgs'], [{ name: 'auto-gomemlimit.ratio', value: '0.7' }])
    assert.ok(calls().indexOf(`chart ${cluster} observability-metrics-prometheus`) < calls().indexOf(`k3d-${cluster} -n openriti-observability-plane patch prometheusagent`), 'the module writes its own 200 again, so ours comes after it')
  }
})

test('the machine goes off: nothing moves to the other node in the last seconds, and after the start both nodes take programs again', () => {
  // As on 25 December 2026: k3d empties the first node of production while it stops, and the second one had to carry 42 programs instead of 31.
  play('docker', `case "$*" in *"label=k3d.cluster=production"*"role=server"*) echo k3d-production-server-0 ;; *"label=k3d.cluster=production"*"role=agent"*) echo k3d-production-agent-0 ;; *"label=k3d.cluster="*"role=server"*) echo k3d-one-server-0 ;; "ps -q --filter label=app=pavedroads") echo box ;; esac`)
  play('k3d'); play('kubectl')
  const both = 'k3d-production-server-0 k3d-production-agent-0'
  const order = (...lines: string[]) => { let from = 0; const all = calls(); for (const line of lines) { const at = all.indexOf(line, from); assert.ok(at >= 0, `"${line}" is missing, or too early:\n${all}`); from = at + line.length } }
  let { status, said } = bash('./power off')
  assert.equal(status, 0, said)
  order(`cordon ${both}`, 'docker stop -t 60', 'k3d cluster stop --all', 'docker stop -t 15 box')
  assert.doesNotMatch(calls(), /cordon k3d-one/, 'where one node is alone, everything waits for it anyway')

  rmSync(join(folder, 'calls')); ({ status, said } = bash('./power on'))
  assert.equal(status, 0, said)
  order('docker stop -t 60', 'k3d cluster start production', '--context k3d-production wait node --all', `--context k3d-production uncordon ${both}`, '--context k3d-production -n kube-system rollout status deploy/coredns')
  assert.doesNotMatch(calls(), /stop -t 15/, 'at a start the door and the stores run already')
})

test('a cluster that does not answer any more is no reason to stay on', () => {
  play('docker', 'case "$*" in *"label=k3d.cluster=production"*"role=server"*) echo k3d-production-server-0 ;; *"label=k3d.cluster=production"*"role=agent"*) echo k3d-production-agent-0 ;; esac')
  play('k3d'); play('kubectl', 'exit 1')
  const { status, said } = bash('./power off')
  assert.equal(status, 0, said)
  assert.match(calls(), /docker stop -t 60 k3d-production-server-0 k3d-production-agent-0/)
})
