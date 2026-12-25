// The few calls to Kubernetes, with the program's own short pass. The certificate of the cluster comes from NODE_EXTRA_CA_CERTS.
import { readFileSync } from 'node:fs'
import type { Kube } from './cells.ts'

export function kubernetes(address: string, passFile = '/var/run/secrets/kubernetes.io/serviceaccount/token'): Kube {
  const ask = async (method: string, path: string, body?: unknown) => {
    const answer = await fetch(address + path, {
      method, signal: AbortSignal.timeout(10_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Bearer ${readFileSync(passFile, 'utf8').trim()}`, ...(body === undefined ? {} : { 'content-type': 'application/merge-patch+json' }) },
    })
    const said = await answer.json().catch(() => ({})) as any
    if (!answer.ok) throw new Error(`Kubernetes said no to ${method} ${path}: ${answer.status} ${said.message ?? ''}`)
    return said
  }
  return { get: path => ask('GET', path), list: async path => (await ask('GET', path)).items, patch: (path, body) => ask('PATCH', path, body) }
}
