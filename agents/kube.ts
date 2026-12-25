// The few calls to Kubernetes, with the program's own short pass. The certificate of the cluster comes from NODE_EXTRA_CA_CERTS.
import { readFileSync } from 'node:fs'
import type { Cluster, Form, Pod } from './round.ts'

export function kubernetes(address: string, passFile = '/var/run/secrets/kubernetes.io/serviceaccount/token', space = 'agent-tasks'): Cluster {
  const ask = async (method: string, path: string, body?: object): Promise<any> => {
    const answer = await fetch(`${address}/api/v1/namespaces/${space}/${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000), ...(body ? { body: JSON.stringify(body) } : {}),
      headers: { authorization: `Bearer ${readFileSync(passFile, 'utf8').trim()}`, 'content-type': 'application/json' },
    })
    const said = await answer.json().catch(() => ({})) as { message?: string }
    // Somebody was faster: the workspace is there already, or gone already.
    if ((method === 'POST' && answer.status === 409) || (method === 'DELETE' && answer.status === 404)) return said
    if (!answer.ok) throw new Error(`Kubernetes said no to ${method} ${path}: ${answer.status} ${said.message ?? ''}`)
    return said
  }
  return {
    form: async () => (await ask('GET', 'podtemplates/task')).template as Form,
    pods: async () => (await ask('GET', 'pods')).items as Pod[],
    start: pod => ask('POST', 'pods', pod),
    remove: name => ask('DELETE', `pods/${name}?gracePeriodSeconds=5`),
  }
}
