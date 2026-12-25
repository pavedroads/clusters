// The only two things that this program can do to an app in production: every call back to the version before, or stop it.
// It starts nothing new. It moves calls and copies between versions that the cell holds already.
export type Kube = {
  list(path: string): Promise<any[]>
  get(path: string): Promise<any>
  patch(path: string, body: unknown): Promise<any>
}
/** What stands on the cell afterwards, for the page, for Security, and for this program when it was cut off. */
export type Use = { do: 'back' | 'stop', who: string, at: string, state: string, copies?: { [deployment: string]: number }, over?: string, before?: Omit<Use, 'copies' | 'before'>[] }
export type App = { app: string, cell: string, back: { [component: string]: 'main' | 'next' }, marked: boolean, use?: Use }

const MARK = 'pavedroads.dev/by-hand', SAID = 'pavedroads.dev/by-hand-said', BACK = 'pavedroads.dev/back'
const GAVE_WAY = 'left to a newer touch'
const read = (text: string | undefined) => { try { return JSON.parse(text ?? '') } catch { return undefined } }
const imageOf = (deployment: any): string | undefined => deployment?.spec.template.spec.containers[0].image.split('@')[1]
const apps = (cell: string) => `/apis/apps/v1/namespaces/${cell}/deployments`, jobs = (cell: string, kind: string) => `/apis/batch/v1/namespaces/${cell}/${kind}`

export async function appsIn(kube: Kube): Promise<App[]> {
  const cells = await kube.list('/api/v1/namespaces?labelSelector=openriti.dev/environment%3Dproduction,pavedroads.dev/app')
  return cells.map(({ metadata: { name, labels, annotations = {} } }) => ({ app: labels['pavedroads.dev/app'], cell: name, back: read(annotations[BACK]) ?? {}, marked: MARK in labels, use: read(annotations[SAID]) }))
    .sort((a, b) => a.app < b.app ? -1 : 1)
}

const write = (kube: Kube, cell: string, use: Use) => kube.patch(`/api/v1/namespaces/${cell}`, { metadata: { labels: { [MARK]: use.over ? null : use.who }, annotations: { [SAID]: JSON.stringify(use) } } })

/** The newest touch counts. Whoever finds a newer one than their own on the cell leaves the cell to it. */
const newer = async (kube: Kube, cell: string, than: Use) => (await appsIn(kube)).some(one => one.cell === cell && one.use !== undefined && one.use.at > than.at)

/** First the mark: from then on the delivery leaves this cell alone. It goes away when Git says the same. The nine uses before stay on the cell too, for Security. */
export async function begin(kube: Kube, { app, cell, back, marked, use: before }: App, act: 'back' | 'stop', who: string): Promise<App> {
  if (act === 'back' && !Object.keys(back).length) throw new Error(`${app} has no version to go back to right now. Stop it, or call Platform.`)
  const now = Object.fromEntries((await kube.list(apps(cell))).map(d => [d.metadata.name, Math.max(d.spec.replicas, (marked ? before?.copies?.[d.metadata.name] : undefined) ?? 0)]))
  const { copies: _, before: older = [], ...last } = before ?? {} as Use
  const use: Use = { do: act, who, at: new Date().toISOString(), state: 'at work', copies: now, ...(before ? { before: [...older, { ...last, state: last.state === 'at work' ? GAVE_WAY : last.state }].slice(-9) } : {}) }
  await write(kube, cell, use)
  return { app, cell, back, marked: true, use }
}

/** Safe to run again from the start, so a use that was cut off is finished by the next copy of this program. */
export async function finish(kube: Kube, one: App, pause = 1_000): Promise<string> {
  const { app, cell, back, use } = one, scale = (name: string, replicas: number) => kube.patch(`${apps(cell)}/${name}/scale`, { spec: { replicas } })
  const all = async () => new Map<string, any>((await kube.list(apps(cell))).map(d => [d.metadata.name, d]))
  // The clocks of jobs stop in both cases: a job has one line only.
  for (const { metadata: { name } } of await kube.list(jobs(cell, 'cronjobs'))) await kube.patch(`${jobs(cell, 'cronjobs')}/${name}`, { spec: { suspend: true } })
  let state = 'stopped. Its data stays'
  if (use!.do === 'stop') {
    for (const { metadata: { name }, status } of await kube.list(jobs(cell, 'jobs'))) if (status?.active) await kube.patch(`${jobs(cell, 'jobs')}/${name}`, { spec: { suspend: true } })
    for (const name of (await all()).keys()) await scale(name, 0)
  } else {
    const lines = Object.entries(back).map(([part, line]) => { const main = `${app}-${part}`, next = `${main}-next`; return { main, good: line === 'next' ? next : main, bad: line === 'next' ? main : next } })
    // 1. The good version gets as many copies as the other one had, and no call before it is ready.
    for (const { good, bad } of lines) await scale(good, Math.max(use!.copies?.[good] ?? 0, use!.copies?.[bad] ?? 0, 1))
    for (let i = 0; ; i++) {
      if (await newer(kube, cell, use!)) return GAVE_WAY
      const now = await all(), waits = lines.filter(({ good }) => (now.get(good)?.status?.readyReplicas ?? 0) < (now.get(good)?.spec.replicas ?? 1))
      if (!waits.length) break
      if (i >= 180) return end(`the version before does not start (${waits.map(l => l.good).join(', ')}). No call was moved. Stop the app, or call Platform`)
      await new Promise(done => setTimeout(done, pause))
    }
    // 2. Every call goes to it: at the gateway, and from app to app.
    const good = (name: string) => lines.find(l => l.main === name.replace(/-next$/, ''))?.good ?? name
    for (const { metadata: { name }, spec } of await kube.list(`/apis/gateway.networking.k8s.io/v1/namespaces/${cell}/httproutes`)) {
      await kube.patch(`/apis/gateway.networking.k8s.io/v1/namespaces/${cell}/httproutes/${name}`, { spec: { rules: spec.rules.map((rule: any) => ({ ...rule, backendRefs: [{ ...rule.backendRefs[0], name: good(rule.backendRefs[0].name), weight: 100 }] })) } })
    }
    for (const { metadata: { name }, spec } of await kube.list(`/apis/cilium.io/v2/namespaces/${cell}/ciliumenvoyconfigs`)) {
      for (const { route } of spec.resources.flatMap((r: any) => r.virtual_hosts ?? []).flatMap((h: any) => h.routes)) {
        const [, space, service, port] = /^([^/]+)\/([^:]+):(.+)$/.exec(route.weighted_clusters.clusters[0].name)!
        route.weighted_clusters.clusters = [{ name: `${space}/${good(service)}:${port}`, weight: 100 }]
      }
      await kube.patch(`/apis/cilium.io/v2/namespaces/${cell}/ciliumenvoyconfigs/${name}`, { spec: { resources: spec.resources } })
    }
    if (await newer(kube, cell, use!)) return GAVE_WAY
    // 3. The other version stops, with every component that only it has. Its last calls have the time that its cell gives them.
    const now = await all(), known = lines.flatMap(l => [l.good, l.bad]), wanted = lines.map(l => imageOf(now.get(l.good)))
    const more = [...now].filter(([name, d]) => !known.includes(name) && d.spec.replicas > 0 && !wanted.includes(imageOf(d))).map(([name]) => name)
    for (const name of [...lines.map(l => l.bad), ...more]) if (now.get(name)?.spec.replicas) await scale(name, 0)
    state = `back at the version before${more.length ? `. It has no ${more.map(name => name.replace(`${app}-`, '').replace(/-next$/, '')).join(' and no ')}, so that stopped` : ''}`
  }
  return end(state)

  async function end(state: string) {
    if (await newer(kube, cell, use!)) return GAVE_WAY
    await write(kube, cell, { ...use!, state })
    return state
  }
}

/** Git says the same as this cell: it names the version that runs here, or the stop. A file that nobody can read says nothing. */
export async function letGo(kube: Kube, { cell, use }: App, file: string): Promise<boolean> {
  const wanted = /^image: ["']?(sha256:[0-9a-f]{64})["']?\s*$/m.exec(file)?.[1]
  const runs = (await kube.list(apps(cell))).filter(d => d.spec.replicas > 0).map(imageOf)
  const same = use!.do === 'stop' ? /^paused: \S/m.test(file) : wanted !== undefined && runs.length > 0 && runs.every(image => image === wanted)
  if (!same || await newer(kube, cell, use!)) return false
  await write(kube, cell, { ...use!, over: new Date().toISOString() })
  return true
}
