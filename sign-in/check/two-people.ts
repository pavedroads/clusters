// Fills the folder that Keycloak reads at its start: our realm, one invented person, and one real account with the number 4711.
// node check/two-people.ts FOLDER, with SEED_FILE
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { account } from '../people/keycloak.ts'
import type { Person } from '../people/org.ts'

const to = process.argv[2], from = join(import.meta.dirname, '..')
const seed = readFileSync(process.env.SEED_FILE!, 'utf8').trim()
const groups = ['checkout', 'checkout-engineer', 'everyone']
const people: Person[] = [
  { name: 'leila-haddad', invented: true, person: 'leila-haddad', plays: [], groups, away: false },
  { name: 'a-real-account', invented: false, number: '4711', person: 'a-real-account', plays: [], groups, away: false },
]
const realm = JSON.parse(readFileSync(join(from, 'pavedroads-realm.json'), 'utf8'))
writeFileSync(join(to, 'pavedroads-realm.json'), JSON.stringify({ ...realm, groups: groups.map(name => ({ name })) }))
copyFileSync(join(from, 'pavedroads-users-0.json'), join(to, 'pavedroads-users-0.json'))
writeFileSync(join(to, 'pavedroads-users-1.json'), JSON.stringify({ realm: 'pavedroads', users: people.map(p => account(p, seed)) }))
