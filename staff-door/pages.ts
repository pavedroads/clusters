// Who may come to which page. It follows from the routes that the type `paved-staff` makes out of `openTo` in an app file, and from nothing that a browser sends.
import { readFileSync } from 'node:fs'

/** `who` is `staff`, or teams: `team-settlement`, `team-checkout.team-settlement`. Empty: two routes say two things, so nobody comes in. */
export type Page = { who: string, app: string }
export type Route = { metadata: { name: string, namespace?: string, labels?: Record<string, string> }, spec?: { hostnames?: string[] } }

const LABEL = 'pavedroads.dev/open-to'

export function pagesIn(routes: Route[]): Map<string, Page> {
  const all = new Map<string, Page>()
  for (const { metadata: { labels = {} }, spec } of routes) for (const host of spec?.hostnames ?? []) {
    const who = labels[LABEL] ?? '', other = all.get(host)
    all.set(host, { who: other && other.who !== who ? '' : who, app: labels['pavedroads.dev/app'] ?? host.split('.')[0]! })
  }
  return all
}

/** May this person come to this page? An owner is no exception: a page of a team is for its people. */
export const mayCome = (who: string, groups: string[]): boolean =>
  who.split('.').some(one => one === 'staff' ? groups.includes('everyone') : /^team-./.test(one) && groups.includes(one.slice('team-'.length)))

export class Pages {
  #list: () => Promise<Route[]>
  #known: Map<string, Page> | undefined
  #tried = -Infinity
  #running: Promise<void> | undefined

  constructor(list: () => Promise<Route[]>) { this.#list = list }

  /** False until the routes were read once. */
  get ready(): boolean { return this.#known !== undefined }

  /** While Kubernetes is silent, the last answer counts: the gateway keeps its routes too. */
  look(): Promise<void> {
    this.#tried = Date.now()
    return this.#running ??= this.#list().then(routes => { this.#known = pagesIn(routes) }).finally(() => { this.#running = undefined })
  }

  /** A page that we don't know may be a second old, so we look once more. */
  async find(host: string): Promise<Page | undefined> {
    if (!this.#known?.has(host) && Date.now() - this.#tried > 1_000) await this.look().catch(() => {})
    return this.#known?.get(host)
  }
}

/** The certificate of the cluster comes from NODE_EXTRA_CA_CERTS. The pass is read each time, because it changes. */
export async function routesOfThisCluster(): Promise<Route[]> {
  const pass = readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8')
  const answer = await fetch(`https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}/apis/gateway.networking.k8s.io/v1/httproutes?labelSelector=${LABEL}`, { headers: { authorization: `Bearer ${pass}` }, signal: AbortSignal.timeout(5_000) })
  if (!answer.ok) throw new Error(`Kubernetes answered ${answer.status}`)
  return (await answer.json() as { items: Route[] }).items
}
