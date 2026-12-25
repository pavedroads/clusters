// One look: Pave names the tasks that are open, and each one gets a workspace of its own, a pod with the name of the task.
// What counts stands in Pave and in the cluster, never here. So this program can end at any moment, and the next look goes on.

/** began: when its program first asked for it. Until then no time runs, so a task may wait for room. */
export type Task = { task: string, agent: string, began: string | null }
export type Pod = {
  metadata: { name: string, annotations?: Record<string, string>, deletionTimestamp?: string }
  status?: { phase?: string, conditions?: { type: string, lastTransitionTime?: string }[], initContainerStatuses?: { state?: { terminated?: { finishedAt?: string } } }[], containerStatuses?: { state?: { terminated?: { finishedAt?: string } } }[] }
}
export type Form = { metadata: { labels: Record<string, string> }, spec: object }
export type Cluster = { form: () => Promise<Form>, pods: () => Promise<Pod[]>, start: (pod: object) => Promise<unknown>, remove: (name: string) => Promise<unknown> }
export type Look = {
  tasks: () => Promise<Task[]>                          // what Pave names, the oldest first
  cluster: Cluster
  /** What a workspace has to be told, because it can look up no name: the numbers of its two doors, and of every way that has to be shut. */
  numbers: () => Promise<Record<string, string>>
  say: (level: string, text: string) => void
  over: Map<string, number>                             // since when a task is no longer open
  most?: number
  now?: () => number
}

const AGAIN = 'pavedroads.dev/again', MINUTE = 60_000
const ended = (pod: Pod) => pod.status?.phase === 'Succeeded' || pod.status?.phase === 'Failed'
const endedAt = (pod: Pod) => Math.max(0, ...[...pod.status?.initContainerStatuses ?? [], ...pod.status?.containerStatuses ?? []].map(one => Date.parse(one.state?.terminated?.finishedAt ?? '') || 0))

export async function look({ tasks, cluster, numbers, say, over, most = 2, now = Date.now }: Look): Promise<void> {
  const open = await tasks(), pods = await cluster.pods()      // Pave is away? Then nothing changes: what runs, runs on
  for (const { task } of open) over.delete(task)
  // Its workspace goes a minute later, so that its last lines have reached the store of lines. Pave refuses it every step until then.
  for (const { metadata: { name, deletionTimestamp } } of pods) if (!open.some(one => one.task === name) && !deletionTimestamp) {
    if (!over.has(name)) over.set(name, now())
    if (now() - over.get(name)! < MINUTE) continue
    await cluster.remove(name)
    over.delete(name)
    say('info', `${name} is over, and its workspace is gone`)
  }
  let room = most - pods.filter(pod => !ended(pod)).length
  for (const { task, agent, began } of open) {
    // Both become names in the cluster. Pave gives good ones, and this holds when it does not.
    if (!/^r-[0-9]{1,12}$/.test(task) || !/^[a-z][a-z0-9-]{0,40}$/.test(agent)) { say('error', `Pave named a task that is none: ${JSON.stringify([task, agent]).slice(0, 100)}`); continue }
    const pod = pods.find(one => one.metadata.name === task)
    if (pod) {
      if (!ended(pod) || pod.metadata.deletionTimestamp) continue
      // It ended, and its task is still open. Had it begun, then its program starts once more, only to hand over what is there: never a second time.
      if (began ? pod.metadata.annotations?.[AGAIN] : now() - endedAt(pod) < MINUTE) continue
      await cluster.remove(task)
      say('error', began ? `${task} ended in the middle. Its program starts once more, to hand over what is there` : `${task} could not begin. It is tried again`)
    }
    if (room <= 0) continue
    room--
    try {
      const form = await cluster.form()
      await cluster.start({
        apiVersion: 'v1', kind: 'Pod', spec: { ...form.spec, serviceAccountName: agent },
        metadata: { name: task, labels: form.metadata.labels, annotations: { ...await numbers(), ...(began ? { [AGAIN]: 'yes' } : {}) } },
      })
      say('info', `${task} begins, for ${agent}`)
    } catch (error) { say('error', `${task} did not begin: ${(error as Error).message}`) }      // the others go on
  }
}
