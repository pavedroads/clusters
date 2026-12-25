// How long can somebody still do something after they were put out? Run this, then take their line out, and compare the times.
// It behaves like a thief: it renews both passes every ten seconds, for as long as that works.
// node check/gone.ts owen-price
import { readFileSync } from 'node:fs'
import { issuer, open, signInAs } from './sign-in-as.ts'

const name = process.argv[2], seed = readFileSync(process.env.SEED_FILE ?? '/srv/secrets/sign-in/seed', 'utf8').trim()
const engine = process.env.OPENRITI ?? 'http://openriti.pavedroads.localhost:7080/api/v1/namespaces/pavedroads/projects'
const doors = [
  { door: 'Pave and the approval page', client: 'pave', ask: `${issuer}/protocol/openid-connect/userinfo`, pass: '', renew: '', shut: false },
  { door: 'OpenRiti', client: 'riti', ask: engine, pass: '', renew: '', shut: false },
]
const say = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} UTC  ${text}`)
const answer = async (d: typeof doors[0]) => (await open(d.ask, undefined, { authorization: `Bearer ${d.pass}` })).status

for (const d of doors) {
  const got = await signInAs(name, seed, d.client)
  Object.assign(d, { pass: got.access_token, renew: got.refresh_token })
  const status = await answer(d)
  if (status === 401) throw new Error(`${d.door} does not let ${name} in at all, so there is nothing to measure`)
  say(`${d.door} is open for ${name} (${status})`)
}
say('Now put them out')
for (const end = Date.now() + 1_200_000; Date.now() < end && doors.some(d => !d.shut);) {
  await new Promise(done => setTimeout(done, Number(process.env.PAUSE ?? 10_000)))
  for (const d of doors.filter(d => !d.shut)) {
    const next = await open(`${issuer}/protocol/openid-connect/token`, { grant_type: 'refresh_token', client_id: d.client, refresh_token: d.renew })
    if (next.status === 200) { const got = JSON.parse(next.text); Object.assign(d, { pass: got.access_token, renew: got.refresh_token }) }
    if (await answer(d) === 401) { d.shut = true; say(`${d.door} is shut`) }
  }
}
process.exitCode = doors.some(d => !d.shut) ? 1 : 0
