// What the door asks of its own cluster: which copy of an app runs, the tool beside it, and the way in and out of the tool. Nothing else, and its rights say the same.
export type Pod = { metadata: { name: string, namespace: string, deletionTimestamp?: string }, spec: { ephemeralContainers?: { name: string }[] }, status?: { conditions?: { type: string, status: string }[], ephemeralContainerStatuses?: { name: string, state?: { running?: object, terminated?: { reason?: string }, waiting?: { reason?: string } } }[] } }
export type Line = { write: (text: string) => void, close: () => void }

const SECURITY = { runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } }

export class Cluster {
  readonly #at: string
  readonly #pass: () => string
  readonly #warned: (text: string) => void
  constructor(at: string, pass: () => string, warned: (text: string) => void = () => {}) { this.#at = at; this.#pass = pass; this.#warned = warned }

  async #ask(method: string, path: string, body?: unknown): Promise<any> {
    const answer = await fetch(this.#at + path, {
      method, signal: AbortSignal.timeout(20_000), ...(body ? { body: JSON.stringify(body) } : {}),
      headers: { authorization: `Bearer ${this.#pass()}`, ...(body ? { 'content-type': 'application/strategic-merge-patch+json' } : {}) },
    }).catch(error => { throw new Error(`Kubernetes does not answer: ${error.cause?.code ?? error.message}`) })
    // A rule that only warns says so here. Nothing of that gets lost.
    if (answer.headers.get('warning')) this.#warned(answer.headers.get('warning')!)
    if (answer.status === 404) return undefined
    if (!answer.ok) throw Object.assign(new Error(`Kubernetes said ${answer.status}: ${((await answer.json().catch(() => ({}))) as any).message ?? ''}`), { status: answer.status })
    return answer.json()
  }

  /** The namespace of an app in one environment. The cell carries both names, and only the link of OpenRiti writes them. */
  async cell(app: string, environment: string): Promise<string | undefined> {
    const { items = [] } = await this.#ask('GET', `/api/v1/namespaces?labelSelector=${encodeURIComponent(`pavedroads.dev/app=${app},openriti.dev/environment=${environment}`)}`) ?? {}
    return items.length === 1 ? items[0].metadata.name : undefined
  }
  /** The copies of the version that everybody gets. One that only a few get is called <component>-next, and nobody looks into that. */
  async pods(namespace: string, component: string): Promise<Pod[]> {
    return (await this.#ask('GET', `/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(`app.kubernetes.io/name=${component}`)}`))?.items ?? []
  }
  pod = (namespace: string, name: string): Promise<Pod | undefined> => this.#ask('GET', `/api/v1/namespaces/${namespace}/pods/${name}`)

  /** Exactly our tool, as it was signed: no command, no setting, no file. */
  start = (namespace: string, pod: string, name: string, image: string): Promise<Pod | undefined> =>
    this.#ask('PATCH', `/api/v1/namespaces/${namespace}/pods/${pod}/ephemeralcontainers`, { spec: { ephemeralContainers: [{ name, image, targetContainerName: 'main', stdin: true, securityContext: SECURITY }] } })

  /** Hangs on to the tool that runs already. This never starts anything: that would be `exec`, and the door has no right to it. */
  attach(namespace: string, pod: string, name: string, heard: (text: string) => void, over: () => void): Promise<Line> {
    const url = `${this.#at.replace(/^http/, 'ws')}/api/v1/namespaces/${namespace}/pods/${pod}/attach?container=${name}&stdin=true&stdout=true&stderr=true`
    const way = new WebSocket(url, { protocols: ['v5.channel.k8s.io', 'v4.channel.k8s.io'], headers: { authorization: `Bearer ${this.#pass()}` } } as any), words = new TextDecoder()
    way.binaryType = 'arraybuffer'
    // The first byte names the channel: 0 goes in, 1 and 2 come out, 3 says how it ended.
    way.addEventListener('message', ({ data }) => { const bytes = typeof data === 'string' ? Buffer.from(data) : new Uint8Array(data as ArrayBuffer); if (bytes[0] === 1 || bytes[0] === 2) heard(words.decode(bytes.subarray(1), { stream: true })) })
    return new Promise((done, failed) => {
      const late = setTimeout(() => { failed(new Error('The way to the tool did not open')); way.close() }, 15_000)
      way.addEventListener('open', () => { clearTimeout(late); done({ write: text => way.send(Buffer.concat([Buffer.from([0]), Buffer.from(text)])), close: () => way.close() }) })
      way.addEventListener('close', () => { clearTimeout(late); failed(new Error('The way to the tool closed')); over() })
      way.addEventListener('error', () => {})          // `close` follows
    })
  }
}
