// Pages for our own people: what the gateways have to do, beside the program in staff-door/.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { files, objects, text } from './files.ts'

const of = (path: string) => objects(files.find(file => file.path === path)!)
const gateway = of('gateway/staff.yaml'), policy = (at: string) => gateway.filter(one => one.kind === 'TrafficPolicy' && one.spec.targetRefs.some((to: any) => to.kind === 'Gateway' && to.name === at))
const places = ['nonprod', 'production'].map(place => of(`programs/staff-door-${place}.yaml`))

test('the private gateway asks who is there before each call, and no answer is a no', () => {
  const [ask] = policy('gateway-staff'), { extAuth } = gateway.find(one => one.kind === 'GatewayExtension' && one.metadata.name === ask.spec.extAuth.extensionRef.name).spec
  assert.equal(extAuth.failOpen, false)
  assert.equal(extAuth.statusOnError, 503)
  assert.deepEqual(extAuth.httpService.authorizationResponse.headersToBackend, ['x-pavedroads-person'])
  for (const objects of places) assert.ok(objects.some(one => one.kind === 'Service' && one.metadata.name === extAuth.httpService.backendRef.name && one.spec.ports[0].port === extAuth.httpService.backendRef.port))
})

test('nobody brings a name along to the public gateway', () => {
  assert.deepEqual(policy('gateway-default').flatMap(one => one.spec.headerModifiers?.request?.remove ?? []), ['x-pavedroads-person'])
})

test('each environment has one address to come back to, and the sign-in knows it', () => {
  const hosts = places.flatMap(objects => objects.find(one => one.kind === 'HTTPRoute').spec.hostnames), client = JSON.parse(text('sign-in/pavedroads-realm.json')).clients.find((one: any) => one.clientId === 'staff-door')
  assert.deepEqual(hosts.map((host: string) => host.split('.')[2]), ['development', 'staging', 'production'])
  assert.deepEqual(client.redirectUris, hosts.map((host: string) => `http://${host}:7080/signed-in`))
  assert.deepEqual(client.attributes['post.logout.redirect.uris'].split('##'), hosts.map((host: string) => `http://${host}:7080/signed-out`))
})

test('production gets what was tried in nonprod, twice', () => {
  const [small, big] = places.map(objects => structuredClone(objects).map(one => {
    if (one.kind === 'HTTPRoute') delete one.spec.hostnames
    if (one.kind === 'Deployment') { delete one.spec.replicas; delete one.spec.template.spec.topologySpreadConstraints }
    return one
  }))
  assert.deepEqual(big, small)
  assert.deepEqual(places.map(objects => objects.find(one => one.kind === 'Deployment').spec.replicas), [1, 2])
})
