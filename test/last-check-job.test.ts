// The hourly test of the last check: what the job may do, and when its result calls Security. Prometheus' own tool plays the figures.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { stringify } from 'yaml'
import { files, objects, text } from './files.ts'

const all = objects(files.find(file => file.path === 'programs/last-check-test.yaml')!)
const of = (kind: string) => all.filter(one => one.kind === kind)

test('the hourly test may ask two things and do nothing', () => {
  assert.deepEqual(of('Role').map(role => [role.metadata.namespace, role.rules]), [
    ['dp-pavedroads-practice-lett-production-637dea0b', [{ apiGroups: [''], resources: ['pods'], verbs: ['create'] }]],
    ['look-door', [{ apiGroups: [''], resources: ['pods/ephemeralcontainers'], verbs: ['patch'] }]]])
  assert.deepEqual([...of('ClusterRole'), ...of('ClusterRoleBinding')], [])
  const [rule] = of('ValidatingAdmissionPolicy').map(one => one.spec)
  assert.equal(rule.failurePolicy, 'Fail')
  assert.equal(rule.matchConditions[0].expression, 'request.userInfo.username == "system:serviceaccount:look-door:last-check-test"')
  assert.equal(rule.validations[0].expression, 'request.?dryRun.orValue(false)')
  assert.deepEqual(of('ValidatingAdmissionPolicyBinding')[0].spec, { policyName: 'last-check-test-only-asks', validationActions: ['Deny'] })
})

test('it runs once an hour, in production, from the signed store, and asks for an image of an app', () => {
  assert.match(text('programs/last-check-test.yaml'), /^# clusters: production\n/)
  const { schedule, timeZone, concurrencyPolicy, jobTemplate } = of('CronJob')[0].spec, [program] = jobTemplate.spec.template.spec.containers
  assert.deepEqual([schedule, timeZone, concurrencyPolicy, jobTemplate.spec.backoffLimit], ['17 * * * *', 'Etc/UTC', 'Forbid', 0])
  assert.match(program.image, /^store\.pavedroads\.internal\/pavedroads\/last-check-test@sha256:[0-9a-f]{64}$/)
  assert.match(program.env.find((one: any) => one.name === 'IMAGE').value, /^store\.pavedroads\.internal\/pavedroads\/practice-letters@sha256:[0-9a-f]{64}$/)
})

const [name, digest] = text('stores/images.list').split('\n').find(line => line.startsWith('quay.io/prometheus/prometheus:'))!.split(/\s+/)
const skip = spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'Docker is not on this computer'
const folder = mkdtempSync(join(tmpdir(), 'last-check-'))
after(() => rmSync(folder, { recursive: true }))

const job = 'cluster="production", namespace="look-door", cronjob="last-check-test"'
/** One value each minute. The test starts at minute 17, 77 and 137, and a good one ends a minute later. */
const play = (what: string, good: string | undefined, expected: { at: string, alarm: string, rings: boolean }[]) => {
  writeFileSync(join(folder, 'rules.yaml'), stringify(objects(files.find(file => file.path === 'alarms/last-check.yaml')!)[0]!.spec))
  writeFileSync(join(folder, `${what}.yaml`), stringify({ rule_files: ['/alarms/rules.yaml'], evaluation_interval: '30s', tests: [{
    interval: '1m', input_series: [{ series: `kube_cronjob_status_last_schedule_time{${job}}`, values: '_x16 1020x59 4620x59 8220x120' }, ...good ? [{ series: `kube_cronjob_status_last_successful_time{${job}}`, values: good }] : []],
    promql_expr_test: expected.map(({ at, alarm, rings }) => ({ eval_time: at, expr: `count(ALERTS{alertname="${alarm}", alertstate="firing", to="security", cluster="production"})`, exp_samples: rings ? [{ labels: '{}', value: 1 }] : [] }))
  }] }))
  const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '--network', 'none', '--memory', '512m', '--user', `${process.getuid?.()}:${process.getgid?.()}`, '-v', `${folder}:/alarms:ro`, '-w', '/tmp', '--entrypoint', '/bin/promtool', `${name}@${digest}`, 'test', 'rules', `/alarms/${what}.yaml`], { encoding: 'utf8' })
  assert.equal(status, 0, stdout + stderr)
}

test('three good hours call nobody', { skip }, () => play('good', '_x17 1080x59 4680x59 8280x120', ['25m', '85m', '145m', '4h'].flatMap(at => [{ at, alarm: 'LastCheckNotProven', rings: false }, { at, alarm: 'LastCheckNotTried', rings: false }])))
test('the second hour does not end well: Security is called within six minutes, and no longer once an hour ends well', { skip }, () => play('open', '_x17 1080x119 8280x120', [
  { at: '80m', alarm: 'LastCheckNotProven', rings: false }, { at: '83m', alarm: 'LastCheckNotProven', rings: true }, { at: '141m', alarm: 'LastCheckNotProven', rings: false }]))
test('the very first one does not end well: that calls too', { skip }, () => play('first', undefined, [{ at: '18m', alarm: 'LastCheckNotProven', rings: false }, { at: '24m', alarm: 'LastCheckNotProven', rings: true }]))
test('nobody has tried it for two hours: that calls too', { skip }, () => play('silent', '_x17 1080x400', [{ at: '2h', alarm: 'LastCheckNotTried', rings: false }, { at: '2h30m', alarm: 'LastCheckNotTried', rings: true }]))
