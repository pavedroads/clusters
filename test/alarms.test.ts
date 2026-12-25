// When does somebody get called, and when not? Prometheus' own tool plays the figures of a night against our rules, without a cluster.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { alarmWords } from '@pavedroads/specs/words'
import { stringify } from 'yaml'
import { files, objects, text } from './files.ts'

type Series = { series: string, values: string }
type Expected = { at: string, alarm: string, rings: Record<string, string>[] }

const rules = objects(files.find(file => file.path === 'alarms/rules.yaml')!)[0]!.spec as { groups: { name: string, rules: any[] }[] }
const [name, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('quay.io/prometheus/prometheus:'))!.split(/\s+/)
const image = `${name}@${digest}`
const skip = spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'Docker is not on this computer'
const folder = mkdtempSync(join(tmpdir(), 'alarms-'))
after(() => rmSync(folder, { recursive: true }))
writeFileSync(join(folder, 'rules.yaml'), stringify(rules))

const promtool = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '--network', 'none', '--memory', '512m', '--user', `${process.getuid?.()}:${process.getgid?.()}`, '-v', `${folder}:/alarms:ro`, '-w', '/tmp', '--entrypoint', '/bin/promtool', image, ...args], { encoding: 'utf8' })
  return { ok: status === 0, said: stdout + stderr }
}
/** Plays the series, one value each 30 seconds from midnight on, and compares which alarms ring at the hour given. */
const play = (what: string, series: Series[], expected: Expected[]) => {
  const file = `${what.replace(/\W+/g, '-')}.yaml`
  writeFileSync(join(folder, file), stringify({
    rule_files: ['/alarms/rules.yaml'], evaluation_interval: '30s', group_eval_order: rules.groups.map(group => group.name),      // without it, the order changes from run to run
    tests: [{ interval: '30s', input_series: series, promql_expr_test: expected.map(({ at, alarm, rings }) => ({
      eval_time: at, expr: `count by (${['component', 'part', 'cluster', 'tier'].join(', ')}) (ALERTS{alertname="${alarm}", alertstate="firing"})`,
      exp_samples: rings.map(labels => ({ labels: `{${Object.entries(labels).map(([key, value]) => `${key}="${value}"`).join(', ')}}`, value: 1 }))
    })) }]
  }))
  const { ok, said } = promtool('test', 'rules', `/alarms/${file}`)
  assert.ok(ok, said)
}

const cell = (app: string, tier: string, environment = 'production') => ({ cluster: environment === 'production' ? 'production' : 'nonprod', namespace: `dp-pavedroads-${app}-${environment}-0a1b2c3d`, app, tier, environment })
type Cell = ReturnType<typeof cell>
const put = (metric: string, labels: Record<string, string>, values: string): Series => ({ series: `${metric}{${Object.entries(labels).map(([key, value]) => `${key}="${value}"`).join(', ')}}`, values })
const space = (c: Cell) => put('kube_namespace_labels', { cluster: c.cluster, namespace: c.namespace, label_pavedroads_dev_app: c.app, label_pavedroads_dev_tier: c.tier, label_openriti_dev_environment: c.environment }, '1x2000')
const copies = (c: Cell, name: string, wanted: string, ready: string) => [
  put('kube_deployment_spec_replicas', { cluster: c.cluster, namespace: c.namespace, deployment: `${c.app}-${name}` }, wanted),
  put('kube_deployment_status_replicas_available', { cluster: c.cluster, namespace: c.namespace, deployment: `${c.app}-${name}` }, ready)]
const calls = (c: Cell, name: string, status: string, values: string) =>
  put('hubble_http_requests_total', { cluster: c.cluster, destination_namespace: c.namespace, component: `${c.app}-${name}`, destination_pod: `${c.app}-${name}-6b9f7c5d8-abcde`, counted: 'once', status }, values)
const refunds = cell('refunds', 'critical')
const rung = (c: Cell, name: string) => ({ component: `${c.app}-${name}`, cluster: c.cluster, tier: c.tier })

test('promtool can read every rule', { skip }, () => { const { ok, said } = promtool('check', 'rules', '/alarms/rules.yaml'); assert.ok(ok, said) })

test('Four in a hundred: refunds promises 99.9%, four in 100 calls fail since 02:36, and somebody is called at 02:58', { skip }, () => play('four in a hundred', [
  space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'),
  calls(refunds, 'api', '200', '0+50x312 15648+48x400'),
  calls(refunds, 'api', '500', '0x312 2+2x400')
], [
  { at: '2h57m', alarm: 'CallsFail', rings: [] },
  { at: '2h58m', alarm: 'CallsFail', rings: [rung(refunds, 'api')] }
]))

test('an app that takes calls and never answers calls somebody: the gateway counts what it gave up on', { skip }, () => play('it hangs', [
  space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'),
  calls(refunds, 'api', '200', '0+50x100 5000x300'),
  put('envoy_cluster_upstream_rq_timeout', { cluster: refunds.cluster, namespace: refunds.namespace, component: 'refunds-api', pod: 'gateway-default-0' }, '_x100 1+20x300')
], [
  { at: '50m', alarm: 'CallsFail', rings: [] },
  { at: '1h', alarm: 'CallsFail', rings: [rung(refunds, 'api')] }
]))

test('an app that hangs calls somebody also when only other apps call it: they give up after two seconds, and the proxy between them counts that', { skip }, () => {
  const proxy = (what: string, values: string) => put(`envoy_cluster_upstream_rq_${what}`, { cluster: refunds.cluster, namespace: refunds.namespace, component: 'refunds-api', pod: 'cilium-envoy-7x2kd', envoy_cluster_name: `${refunds.namespace}/refunds-api_8080` }, values)
  const well = [space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'), calls(refunds, 'api', '200', '0+50x400')]
  play('it hangs and they give up', [...well, proxy('total', '0+50x100 5050+52x300'), proxy('completed', '0+50x401'), proxy('active', '1x401')], [
    { at: '50m', alarm: 'CallsFail', rings: [] },
    { at: '1h30m', alarm: 'CallsFail', rings: [rung(refunds, 'api')] }
  ])
  play('thirty calls that are still open', [...well, proxy('total', '0+50x100 5030+50x300'), proxy('completed', '0+50x401'), proxy('active', '0x100 30x300')], [{ at: '1h', alarm: 'CallsFail', rings: [] }])
})

test('two bad calls call nobody, however few calls there are', { skip }, () => play('two bad calls', [
  space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'), calls(refunds, 'api', '200', '0+1x20 20x600'), calls(refunds, 'api', '500', '0x10 1 2x600')
], [{ at: '10m', alarm: 'CallsFail', rings: [] }, { at: '1h', alarm: 'CallsFail', rings: [] }]))

test('an app that fails slowly, seven times faster than its goal, calls somebody within six hours', { skip }, () => play('slowly', [
  space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'),
  calls(refunds, 'api', '200', '0+993x1000'), calls(refunds, 'api', '500', '0+7x1000')
], [{ at: '6h', alarm: 'CallsFail', rings: [rung(refunds, 'api')] }]))

test('the app file decides before the tier does', { skip }, () => play('goal of its own', [
  space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'), put('pave_goal_availability', { environment: 'production', app: 'refunds', component: 'refunds-api' }, '0.99x2000'),
  calls(refunds, 'api', '200', '0+48x1000'), calls(refunds, 'api', '500', '0+2x1000')
], [{ at: '3h', alarm: 'CallsFail', rings: [] }]))

test('staging calls nobody', { skip }, () => {
  const staging = cell('refunds', 'critical', 'staging')
  play('staging', [space(staging), ...copies(staging, 'api', '1x2000', '0x2000'), calls(staging, 'api', '500', '0+50x1000')], [{ at: '3h', alarm: 'CallsFail', rings: [] }, { at: '3h', alarm: 'NoCopyReady', rings: [] }])
})

test('answers that take longer than the app file allows call somebody', { skip }, () => {
  const took = (le: string, values: string) => put('hubble_http_request_duration_seconds_bucket', { cluster: refunds.cluster, destination_namespace: refunds.namespace, component: 'refunds-api', counted: 'once', le }, values)
  play('slow', [
    space(refunds), ...copies(refunds, 'api', '2x2000', '2x2000'), put('pave_goal_seconds', { environment: 'production', app: 'refunds', component: 'refunds-api' }, '1x2000'),
    calls(refunds, 'api', '200', '0+50x1000'), took('0.5', '0+50x120 6000+10x800'), took('2.5', '0+50x1000'), took('+Inf', '0+50x1000')
  ], [{ at: '1h', alarm: 'CallsAreSlow', rings: [] }, { at: '1h30m', alarm: 'CallsAreSlow', rings: [rung(refunds, 'api')] }])
})

test('no copy ready for two minutes calls somebody, a release does not, and neither does a component that nobody wants', { skip }, () => play('copies', [
  space(refunds),
  ...copies(refunds, 'api', '2x2000', '2x20 0x2000'),
  ...copies(refunds, 'page', '2x2000', '0x2000'), ...copies(refunds, 'page-next', '2x2000', '2x2000'),
  ...copies(refunds, 'old', '0x2000', '0x2000')
], [{ at: '11m', alarm: 'NoCopyReady', rings: [] }, { at: '14m', alarm: 'NoCopyReady', rings: [rung(refunds, 'api')] }]))

// The names are those of the real store on 25 December 2026: a topic calls its reader refunds-sender, with the app in front. A shorter name here once hid that no app was ever called.
test('the oldest message waits longer than its goal', { skip }, () => {
  const topic = { cluster: 'production', namespace: refunds.namespace, app: 'refunds', stream_name: 'refund-asked' }, worker = { ...topic, consumer_name: 'refunds-sender' }
  play('messages', [
    space(refunds), ...copies(refunds, 'sender', '2x2000', '2x2000'), put('pave_goal_seconds', { environment: 'production', app: 'refunds', component: 'refunds-sender' }, '300x2000'),
    put('jetstream_stream_last_seq', topic, '0+1x2000'), put('jetstream_consumer_ack_floor_stream_seq', worker, '0+1x120 120x2000'),
    put('jetstream_consumer_num_pending', worker, '0x120 1+1x2000'), put('jetstream_consumer_num_ack_pending', worker, '0x2000')
  ], [{ at: '1h', alarm: 'MessageWaits', rings: [] }, { at: '1h4m', alarm: 'MessageWaits', rings: [] }, { at: '1h7m', alarm: 'MessageWaits', rings: [rung(refunds, 'sender')] }])
})

test('A job that never started: payout-file has 45 minutes from 02:30, and a person is called at 03:15', { skip }, () => {
  const payouts = cell('payouts', 'critical'), file = { cluster: 'production', namespace: payouts.namespace, cronjob: 'payouts-payout-file' }
  play('job', [
    space(payouts), put('pave_goal_seconds', { environment: 'production', app: 'payouts', component: 'payouts-payout-file' }, '2700x2000'),
    put('kube_cronjob_next_schedule_time', file, '9000x2000')
  ], [{ at: '3h14m', alarm: 'JobDidNotEnd', rings: [] }, { at: '3h15m', alarm: 'JobDidNotEnd', rings: [rung(payouts, 'payout-file')] }])
})

test('a job that ended badly calls somebody at its time, and one that ended well does not', { skip }, () => {
  const payouts = cell('payouts', 'critical'), of = (job: string) => ({ cluster: 'production', namespace: payouts.namespace, cronjob: `payouts-${job}` })
  play('job that failed', [
    space(payouts), ...['bad', 'good'].flatMap(job => [
      put('pave_goal_seconds', { environment: 'production', app: 'payouts', component: `payouts-${job}` }, '2700x2000'),
      put('kube_cronjob_next_schedule_time', of(job), '9000x300 95400x2000'), put('kube_cronjob_status_last_schedule_time', of(job), '_x300 9000x2000')]),
    put('kube_cronjob_status_last_successful_time', of('good'), '_x320 9600x2000')
  ], [{ at: '3h14m', alarm: 'JobDidNotEnd', rings: [] }, { at: '3h16m', alarm: 'JobDidNotEnd', rings: [rung(payouts, 'bad')] }])
})

/** What Cilium counts: a refused call twice, a refused lookup and a lost packet once. */
const refused = (c: Cell, name: string, values: string, reason = 'POLICY_DENIED') =>
  put('hubble_drop_total', { cluster: c.cluster, source_namespace: c.namespace, source_workload: `${c.app}-${name}`, reason, protocol: 'TCP' }, values)
const both = (at: string, c: Cell, ...names: string[]): Expected[] => [
  { at, alarm: 'ManyBlockedCalls', rings: names.map(name => rung(c, name)) },
  { at, alarm: 'ManyBlockedCallsForSecurity', rings: names.map(name => ({ part: `${c.namespace}/${c.app}-${name}`, cluster: c.cluster, tier: c.tier })) }]

test('an app that knocks on many closed doors calls its team and Security, also when it tries them all in a few seconds', { skip }, () => {
  const payouts = cell('payouts', 'critical')
  play('many doors at once', [space(payouts), refused(payouts, 'api', '_x20 428x200')], [...both('9m30s', payouts), ...both('10m30s', payouts, 'api'), ...both('16m', payouts)])
  play('door after door', [space(payouts), refused(payouts, 'api', '0x20 0+8x100')], [...both('10m', payouts), ...both('15m', payouts, 'api')])
  play('names that nobody may look up', [space(payouts), refused(payouts, 'api', '0x20 0+4x100', 'DROP_REASON_UNKNOWN')], both('15m', payouts, 'api'))
  play('the old and the new version together', [space(payouts), refused(payouts, 'api', '0x20 0+4x100'), refused(payouts, 'api-next', '0x20 0+4x100')], both('15m', payouts, 'api'))
})

test('the store of files of payouts may ask for names in vain, but a closed door that it knocks on calls somebody', { skip }, () => {
  const payouts = cell('payouts', 'critical')
  play('names that the store of files asks for', [space(payouts), refused(payouts, 'files', '0+7x200', 'DROP_REASON_UNKNOWN')], both('30m', payouts))
  play('doors that the store of files knocks on', [space(payouts), refused(payouts, 'files', '0x20 0+8x100')], both('15m', payouts, 'files'))
})

test('one refused call calls nobody, however often it is tried again. Nor does a lost packet, an app in staging, or a figure that was away for a while', { skip }, () => {
  const payouts = cell('payouts', 'critical'), staging = cell('payouts', 'critical', 'staging')
  play('one refused call', [space(payouts), refused(payouts, 'api', '_x20 10 12 12 14x200')], [...both('10m30s', payouts), ...both('13m', payouts)])
  play('twenty in five minutes', [space(payouts), refused(payouts, 'api', '0+4x200')], both('30m', payouts))
  play('lost packets', [space(payouts), refused(payouts, 'api', '0+400x200', 'UNSUPPORTED_L3_PROTOCOL'), refused(payouts, 'api', '0+400x200', 'DROP_EP_NOT_READY')], both('30m', payouts))
  play('staging', [space(staging), refused(staging, 'api', '0+400x200')], both('30m', staging))
  play('figures were away', [space(payouts), refused(payouts, 'api', '1598x40 stale _x40 1598x200')], [...both('40m30s', payouts), ...both('42m', payouts), ...both('50m', payouts)])
})

test('payouts was blocked 214 times: its team reads its name, and what Security gets has no label with the name of the app', { skip }, () => {
  const { app, cluster, namespace, tier } = cell('payouts', 'critical'), component = 'payouts-api', at = { eval_time: '10m30s' }, says = 'was blocked 214 times in five minutes.'
  writeFileSync(join(folder, 'blocked-214-times.yaml'), stringify({
    rule_files: ['/alarms/rules.yaml'], evaluation_interval: '30s', group_eval_order: rules.groups.map(group => group.name),
    tests: [{ interval: '30s', input_series: [space(cell(app, tier)), refused(cell(app, tier), 'api', '_x20 428x200')], alert_rule_test: [
      { ...at, alertname: 'ManyBlockedCalls', exp_alerts: [{ exp_labels: { alarm: 'many-blocked-calls', environment: 'production', cluster, namespace, app, component, tier }, exp_annotations: { says: `${component} ${says}` } }] },
      { ...at, alertname: 'ManyBlockedCallsForSecurity', exp_alerts: [{ exp_labels: { alarm: 'many-blocked-calls', to: 'security', cluster, part: `${namespace}/${component}`, tier }, exp_annotations: { says: `${namespace}/${component} ${says}` } }] }
    ] }]
  }))
  const { ok, said } = promtool('test', 'rules', '/alarms/blocked-214-times.yaml')
  assert.ok(ok, said)
})

test('the network writes down whose call it refused', () => {
  assert.ok(objects(files.find(file => file.path === 'cilium/values.yaml')!)[0]!.hubble.metrics.enabled.includes('drop:labelsContext=source_namespace,source_workload'))
})

test('Silence: when no figure from production has arrived for five minutes, its alarm that always rings is missing', { skip }, () => play('silence', [
  put('up', { cluster: 'production', job: 'kubelet' }, '1x60 _x2000'), put('up', { cluster: 'nonprod', job: 'kubelet' }, '1x2000'), put('up', { job: 'prometheus' }, '1x2000')
], [
  { at: '30m', alarm: 'FiguresArrive', rings: [{ cluster: 'production' }, { cluster: 'nonprod' }, { cluster: 'platform' }] },
  { at: '36m', alarm: 'FiguresArrive', rings: [{ cluster: 'nonprod' }, { cluster: 'platform' }] }
]))

test('a part of the platform without a copy calls somebody too', { skip }, () => play('parts', [
  put('kube_deployment_spec_replicas', { namespace: 'pave', deployment: 'pave-api' }, '1x2000'), put('kube_deployment_status_replicas_available', { namespace: 'pave', deployment: 'pave-api' }, '0x2000'),
  put('kube_statefulset_replicas', { cluster: 'production', namespace: 'openbao', statefulset: 'openbao' }, '1x2000'), put('kube_statefulset_status_replicas_ready', { cluster: 'production', namespace: 'openbao', statefulset: 'openbao' }, '0x2000'),
  put('up', { cluster: 'production', job: 'kubelet' }, '0x2000'),
  // Somebody set it to no copy at all, and forgot it.
  put('kube_deployment_spec_replicas', { cluster: 'production', namespace: 'openbao', deployment: 'letterbox-production' }, '0x2000'), put('kube_deployment_status_replicas_available', { cluster: 'production', namespace: 'openbao', deployment: 'letterbox-production' }, '0x2000')
], [
  { at: '4m', alarm: 'PartNotReady', rings: [] },
  { at: '6m', alarm: 'PartNotReady', rings: [{ part: 'pave/pave-api', cluster: 'platform', tier: 'standard' }, { part: 'openbao/openbao', cluster: 'production', tier: 'critical' }, { part: 'openbao/letterbox-production', cluster: 'production', tier: 'critical' }] },
  { at: '6m', alarm: 'FiguresAreMissing', rings: [{ part: 'figures of kubelet', cluster: 'production', tier: 'critical' }] }
]))

/** What a database says about its copies. Without a cluster: it runs in "platform". */
const database = (name: string, namespace: string, cluster: string | undefined, { waits = '0x4000', left = '0+1x4000', whole }: { waits?: string, left?: string, whole: string }) => {
  const labels = { ...(cluster ? { cluster } : {}), namespace, database: name, pod: `${name}-1` }
  return [put('cnpg_collector_pg_wal_archive_status', { ...labels, value: 'ready' }, waits), put('cnpg_collector_pg_wal_archive_status', { ...labels, value: 'done' }, '20x4000'), put('cnpg_pg_stat_archiver_archived_count', labels, left), put('barman_cloud_cloudnative_pg_io_last_available_backup_timestamp', labels, whole)]
}

test('The copies of a database stop: somebody hears it after a quarter of an hour. A database that is quiet, or busy, or in non-production calls nobody', { skip }, () => play('copies stop', [
  ...database('payments-db', refunds.namespace, 'production', { waits: '0x60 1+1x3940', left: '0+1x60 60x3940', whole: '1x4000' }),      // the store is gone at 00:30
  ...database('pave-db', 'pave', undefined, { waits: '1x4000', left: '0x4000', whole: '1x4000' }),      // a new one that the helper refuses, because the copies of the first one lie there
  ...database('quiet-db', 'quiet', 'production', { left: '7x4000', whole: '1x4000' }),
  ...database('busy-db', 'busy', 'production', { waits: '2x4000', whole: '1x4000' }),
  put('cnpg_collector_pg_wal_archive_status', { cluster: 'nonprod', namespace: 'dp-staging', database: 'ledger-db', value: 'ready' }, '0x4000')
], [
  { at: '29m', alarm: 'CopiesStopped', rings: [{ part: 'pave/pave-db', cluster: 'platform', tier: 'standard' }] },
  { at: '40m', alarm: 'CopiesStopped', rings: [{ part: 'pave/pave-db', cluster: 'platform', tier: 'standard' }] },
  { at: '46m', alarm: 'CopiesStopped', rings: [{ part: 'pave/pave-db', cluster: 'platform', tier: 'standard' }, { part: `${refunds.namespace}/payments-db`, cluster: 'production', tier: 'critical' }] }
]))

test('no whole copy for 26 hours calls somebody, and a database that never had one does after half an hour', { skip }, () => play('no whole copy', [
  ...database('payments-db', refunds.namespace, 'production', { whole: '4500x4000' }),      // from 01:15, and the night after it failed
  ...database('refunds-db', 'dp-refunds', 'production', { whole: '0x4000' })
], [
  { at: '26h40m', alarm: 'NoWholeCopy', rings: [{ part: 'dp-refunds/refunds-db', cluster: 'production', tier: 'critical' }] },
  { at: '27h50m', alarm: 'NoWholeCopy', rings: [{ part: 'dp-refunds/refunds-db', cluster: 'production', tier: 'critical' }, { part: `${refunds.namespace}/payments-db`, cluster: 'production', tier: 'critical' }] }
]))

test('every alarm has a page in the handbook, and the one that always rings needs none', () => {
  const known = alarmWords as readonly string[]
  const words = files.filter(file => file.path.startsWith('alarms/') && file.path.endsWith('.yaml')).flatMap(objects).filter(one => one.kind === 'PrometheusRule')
    .flatMap(one => one.spec.groups).flatMap(group => group.rules).filter(rule => rule.alert).map(rule => rule.labels.alarm)
  assert.ok(words.length > 10)
  for (const word of words) assert.ok(word === 'figures-arrive' || known.includes(word), `${word} is no word of the handbook`)
})

test('the network says which component was called, for the version of today and for the next one, and counts each call once', () => {
  const [component, counted] = objects(files.find(file => file.path === 'cilium/values.yaml')!)[0]!.hubble.metrics.serviceMonitor.metricRelabelings as { regex: string }[]
  const named = (pod: string) => new RegExp(`^(?:${component!.regex})$`).exec(pod)?.[1]
  assert.deepEqual(['refunds-api-6b9f7c5d8-abcde', 'refunds-api-next-6b9f7c5d8-abcde', 'my-refunds-page-65975b955f-z5bdn', 'refunds-db-1'].map(named), ['refunds-api', 'refunds-api', 'my-refunds-page', undefined])
  const once = (side: string, from: string) => new RegExp(`^(?:${counted!.regex})$`).test(`${side};${from}`)
  assert.deepEqual([once('client', 'dp-pavedroads-refunds-production-0a1b2c3d'), once('server', 'dp-pavedroads-refunds-production-0a1b2c3d'), once('server', 'openriti-data-plane')], [true, false, true])
})
