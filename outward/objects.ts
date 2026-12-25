// Prints what Kubernetes has to know about the partners: their files, and one Service with one port for each. `outward/up` brings it into a cluster.
//   node objects.ts <folder with the partner files>
import { readdirSync, readFileSync } from 'node:fs'
import { partnerPort, read } from './partners.ts'

export function objectsOf(folder: string): object {
  const labels = { 'pavedroads.dev/from': 'security-guardrails' }, namespace = 'outward'
  const names = [...read(folder, undefined, line => { throw new Error(line) }).keys()]       // here a broken file is an error: nothing goes in
  return {
    apiVersion: 'v1', kind: 'List', items: [
      { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'partners', namespace, labels }, data: Object.fromEntries(readdirSync(folder).filter(f => f.endsWith('.yaml')).sort().map(f => [f, readFileSync(`${folder}/${f}`, 'utf8')])) },
      ...names.map(name => ({
        apiVersion: 'v1', kind: 'Service', metadata: { name, namespace, labels },
        spec: { selector: { 'pavedroads.dev/gateway': 'outward' }, ports: [{ name: 'http', port: partnerPort(name), targetPort: partnerPort(name) }] },
      })),
    ],
  }
}

if (import.meta.main) console.log(JSON.stringify(objectsOf(process.argv[2]), null, 2))
