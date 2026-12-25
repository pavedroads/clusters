// Which app is calling? Cilium gives every program an address and an identity, and lets nobody use the address of another one.
// So we ask the cluster whose address this is, and never the caller.
import { readFileSync } from 'node:fs'
import type { Caller } from './partners.ts'

/** What we need of a CiliumEndpoint. */
type Endpoint = { status?: { identity?: { labels?: string[] }, networking?: { addressing?: { ipv4?: string, ipv6?: string }[] } } }

const CELL = 'k8s:io.cilium.k8s.namespace.labels.', FRESH = 5_000, STALE = 300_000

/** A program that has just started is not in here: its address or its identity comes a moment later. */
export function callersIn(endpoints: Endpoint[]): Map<string, Caller | 'no app'> {
  const all = new Map<string, Caller | 'no app'>()
  for (const { status } of endpoints) {
    const labels = new Map((status?.identity?.labels ?? []).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    // App and environment come from the namespace, which is the cell. A program can't change them.
    const app = labels.get(`${CELL}pavedroads.dev/app`), environment = labels.get(`${CELL}openriti.dev/environment`)
    if (!labels.has('k8s:io.kubernetes.pod.namespace')) continue
    const caller = app && environment ? { app, environment, component: labels.get('k8s:pavedroads.dev/component') ?? '' } : 'no app'
    for (const { ipv4, ipv6 } of status?.networking?.addressing ?? []) for (const ip of [ipv4, ipv6]) if (ip) all.set(ip, caller)
  }
  return all
}

/** Asks at most once every second, and believes an answer for five. While Kubernetes is silent, what we knew counts for five minutes more. */
export function whoIs(list: () => Promise<Endpoint[]>, now = Date.now) {
  let known = new Map<string, Caller | 'no app'>(), at = -Infinity, tried = -Infinity, running: Promise<void> | undefined
  const look = async () => {
    tried = now()
    try { known = callersIn(await list()); at = now() } catch (error) { if (now() - at > STALE) throw error } finally { running = undefined }
  }
  return async (address: string) => {
    const ip = address.replace(/^::ffff:/, '')
    if (now() - at > FRESH || (!known.has(ip) && now() - tried > 1_000)) await (running ??= look())
    return known.get(ip)
  }
}

/** The certificate of the cluster comes from NODE_EXTRA_CA_CERTS. The pass is read each time, because it changes. */
export async function endpoints(): Promise<Endpoint[]> {
  const pass = readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8')
  const answer = await fetch(`https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}/apis/cilium.io/v2/ciliumendpoints`, { headers: { authorization: `Bearer ${pass}` }, signal: AbortSignal.timeout(5_000) })
  if (!answer.ok) throw new Error(`Kubernetes answered ${answer.status}`)
  return (await answer.json() as any).items
}
