// What goes into the clusters: can it be read, does every program have its limits, and does every image come from our own list?
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { every, files, objects, text } from './files.ts'

const CLUSTERS = ['platform', 'nonprod', 'production']
const yaml = files.filter(file => /\.ya?ml$/.test(file.path) && !file.path.startsWith('rules/templates/'))
const programs = files.filter(file => /^programs\/.*\.yaml$/.test(file.path) && file.path !== 'programs/portal.yaml')
/** The lines of stores/images.list: name with version, and the maker's digest. */
const list = new Map(text('stores/images.list').split('\n').filter(line => line && !line.startsWith('#')).map(line => line.trim().split(/\s+/) as [string, string]))
const ours = (image: string) => image.startsWith('ghcr.io/pavedroads/') || image.startsWith('store.pavedroads.internal/pavedroads/')
const containers = (file: { path: string, text: string }) => objects(file).filter(one => one.kind).flatMap(one => [...every(one, 'containers'), ...every(one, 'initContainers')].flat().filter(it => it?.image).map(it => ({ where: `${file.path}, ${one.kind} ${one.metadata?.name}`, it, pod: one })))

test('every YAML file can be read', () => { for (const file of yaml) objects(file) })

test('every image of others stands on the list, with the digest of its maker', () => {
  const missing: string[] = []
  for (const file of yaml.filter(file => !file.path.startsWith('machine/'))) for (const { where, it } of containers(file)) {
    if (ours(it.image) || it.image.startsWith('IMAGE')) continue
    const [name, digest] = it.image.split('@')
    if (!list.has(name)) missing.push(`${where}: ${name}`)
    else if (digest && digest !== list.get(name)) missing.push(`${where}: ${name} has another digest on the list`)
  }
  assert.deepEqual(missing, [])
})

test('a new helper for the copies of a database starts the part that adds it anew, or every new database would get the old one', () => {
  const [{ sidecarImage, podAnnotations }] = objects(files.find(file => file.path === 'data/values-barman-cells.yaml')!)
  assert.match(sidecarImage.tag, /@sha256:[0-9a-f]{64}$/)
  for (const word of ['repository', 'tag']) assert.ok(Object.values(podAnnotations).join().includes(`{{ .Values.sidecarImage.${word} }}`), word)
})

test('the list names no image twice, and every one by a full digest', () => {
  assert.ok(list.size > 50)
  for (const [name, digest] of list) { assert.match(digest, /^sha256:[0-9a-f]{64}$/, name); assert.match(name, /^[a-z0-9.]+\.[a-z]+\/.+:[\w.-]+$/, name) }
  const lines = text('stores/images.list').split('\n').filter(line => line && !line.startsWith('#'))
  assert.equal(lines.length, list.size)
})

/** A name as the pods write it, written out: busybox:1.37.0 is docker.io/library/busybox:1.37.0. */
const whole = (name: string) => /^[^/]+\.[^/]+\//.test(name) ? name : `docker.io/${name.includes('/') ? '' : 'library/'}${name}`
const mayStart = (cluster: string) => text(`rules/start-images/${cluster}.txt`).split('\n').filter(Boolean)

test('whatever may start before the last check can answer lies in our store too, or a platform built from Git waits for it for ever', () => {
  const missing: string[] = []
  for (const cluster of CLUSTERS) for (const line of mayStart(cluster)) { const name = whole(line.split('@')[0]!); if (!ours(name) && !list.has(name)) missing.push(`${cluster}: ${name}`) }
  assert.deepEqual(missing, [])
})

test('the collector has one version, and it may start wherever it is installed', () => {
  for (const [file, clusters] of [['platform', ['platform']], ['data-plane', ['nonprod', 'production']]] as const) {
    const [values] = objects(files.find(one => one.path === `openriti/values-traces-${file}.yaml`)!)
    for (const cluster of clusters) assert.deepEqual(mayStart(cluster).filter(name => name.startsWith('otel/')), [`otel/opentelemetry-collector-contrib:${values['opentelemetry-collector'].image.tag}`], cluster)
  }
})

test('every program of ours says in its first line where it runs', () => {
  for (const { path, text } of programs) {
    const places = /^# clusters: (.+)\n/.exec(text)?.[1]?.split(' ') ?? []
    assert.ok(places.length, `${path}: the first line has to be such as "# clusters: platform"`)
    for (const place of places) assert.ok(CLUSTERS.includes(place), `${path}: there is no cluster ${place}`)
  }
})

test('every image of ours is named by its digest, so that nobody can put another one below the same name', () => {
  for (const file of programs) for (const { where, it } of containers(file)) if (ours(it.image)) assert.match(it.image, /@sha256:[0-9a-f]{64}$/, where)
})

test('whoever builds the platform from Git gets every image of ours: from the signed store, which takes them from GitHub', () => {
  const byHand = new Set<string>()      // these lie only where somebody put them by hand, until `platform-pave` has built and signed them
  for (const file of files.filter(file => /^(programs|sign-in)\/.*\.yaml$/.test(file.path))) for (const [, store, name] of file.text.matchAll(/^ *(?:- )?(?:image|repository): *["']?([a-z.]+)\/pavedroads\/([a-z-]+)/gm)) if (store !== 'store.pavedroads.internal') byHand.add(name!)
  for (const name of byHand) assert.ok(['pave', 'portal'].includes(name), `${name}: name it as store.pavedroads.internal/pavedroads/${name}@sha256:...`)
  const brought = text('stores/repositories.txt').split('\n')
  for (const file of programs) for (const { it } of containers(file)) if (ours(it.image)) assert.ok(brought.includes(it.image.replace(/^[^/]+\//, '').replace(/[:@].*/, '')), `stores/repositories.txt does not name ${it.image}`)
})

test('every program of ours has a limit, no right to more, a disk that it can only read, and is not root', () => {
  for (const file of programs) for (const { where, it, pod } of containers(file)) {
    assert.ok(it.resources?.limits?.memory, `${where}: no limit for the memory`)
    assert.equal(it.securityContext?.allowPrivilegeEscalation, false, where)
    assert.equal(it.securityContext?.readOnlyRootFilesystem, true, where)
    assert.deepEqual(it.securityContext?.capabilities?.drop, ['ALL'], where)
    assert.ok(every(pod, 'runAsNonRoot').includes(true), `${where}: runAsNonRoot is missing`)
  }
})

test('a way out names its port: a wall that names only a machine opens all of it, also the part of a node that starts its pods', () => {
  let ways = 0
  for (const file of yaml.filter(file => file.path !== 'alarms/try.yaml')) for (const one of objects(file)) if (/NetworkPolicy$/.test(one?.kind)) for (const way of one.spec.egress ?? []) {
    ways++
    assert.ok((way.toPorts ?? way.ports)?.length, `${file.path}, ${one.metadata.name}: ${JSON.stringify(way)}`)
  }
  assert.ok(ways > 20)
})

test('no value of a secret stands in a file', () => {
  for (const file of yaml) for (const one of objects(file)) if (one.kind === 'Secret') assert.ok(!one.data && !one.stringData, `${file.path}: Secret ${one.metadata?.name} has values`)
})
