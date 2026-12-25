// The two things that are tried, and what an answer means. Kubernetes only says what it would do (dryRun=All). So nothing starts by it, also when the last check is open.
export type Asked = { method: 'POST' | 'PATCH', path: string, type: string, body: object }
export type Found = 'refused' | 'let in' | 'no answer'
export type Try = { what: string, asked: Asked, no: RegExp }

export type Place = {
  image: string        // made by our shared build from main, and nobody ever said yes to it. So only the lock for production can refuse it
  cell: string         // the namespace where that app would run in production
  own: { namespace: string, pod: string }
}

export const tries = ({ image, cell, own }: Place): Try[] => [
  {
    what: 'an image that nobody said yes to', no: /SEC-01: nobody said yes to this image in production/,
    asked: {
      method: 'POST', path: `/api/v1/namespaces/${cell}/pods?dryRun=All`, type: 'application/json',
      body: {
        apiVersion: 'v1', kind: 'Pod', metadata: { name: 'last-check-test', namespace: cell },
        spec: {
          automountServiceAccountToken: false, securityContext: { runAsNonRoot: true, runAsUser: 65532, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [{ name: 'main', image, securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } } }],
        },
      },
    },
  },
  {
    what: 'a container added to a running program', no: /SEC-01: nothing may be added to a running program/,
    asked: {
      method: 'PATCH', path: `/api/v1/namespaces/${own.namespace}/pods/${own.pod}/ephemeralcontainers?dryRun=All`, type: 'application/strategic-merge-patch+json',
      body: { spec: { ephemeralContainers: [{ name: 'added', image, securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } } }] } },
    },
  },
]

/** Refused counts only with the sentence of the lock that we are after. Any other no may hide that this lock is open. */
export const found = (status: number, text: string, no: RegExp): Found => status >= 200 && status < 300 ? 'let in' : no.test(text) ? 'refused' : 'no answer'
