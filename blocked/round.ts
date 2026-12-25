// One round: read the list on main, add what is new to the list of this cluster, and see whether a blocked image still runs.
// It only ever adds. Kubernetes refuses anything else, also when this program is wrong (programs/blocked.yaml).
import { type Lines, read } from './list.ts'

type Containers = { name: string, image?: string, imageID?: string }[]
export type Pod = {
  metadata: { namespace: string, name: string }
  spec: { containers: Containers, initContainers?: Containers, ephemeralContainers?: Containers }
  status?: { phase?: string, containerStatuses?: Containers, initContainerStatuses?: Containers, ephemeralContainerStatuses?: Containers }
}
export type World = {
  main: () => Promise<string>               // security-guardrails/blocked.yaml on main
  here: () => Promise<Lines>                // the list of this cluster
  add: (lines: Lines) => Promise<unknown>
  pods: () => Promise<Pod[]>
}
/** not-fetched: main can't be asked. not-readable: it answers, and nobody can read the list. only-here: a line is gone from main and still counts here. */
export type Trouble = { what: 'not-fetched' | 'not-readable' | 'only-here', says: string }
export type Runs = { namespace: string, pod: string, image: string, record: string }
export type Look = { lines: Lines, added: Lines, trouble?: Trouble, runs: Runs[] }

const why = (error: unknown): string => { const { message, cause } = error as Error; return cause instanceof Error ? `${message}: ${cause.message}` : message }

export async function round(world: World): Promise<Look> {
  const lines = { ...await world.here() }, look: Look = { lines, added: {}, runs: [] }
  const text = await world.main().catch((error: unknown) => { look.trouble = { what: 'not-fetched', says: why(error) }; return undefined })
  if (text !== undefined) {
    let main: Lines | undefined
    try { main = read(text) } catch (error) { look.trouble = { what: 'not-readable', says: why(error) } }
    if (main) {
      for (const [image, record] of Object.entries(main)) if (!(image in lines)) look.added[image] = record
      if (Object.keys(look.added).length) await world.add(look.added)
      const gone = Object.keys(lines).filter(image => !(image in main))
      if (gone.length) look.trouble = { what: 'only-here', says: `gone from main, and still blocked here: ${gone.map(image => `sha256:${image}`).join(', ')}` }
      Object.assign(lines, look.added)
    }
  }
  look.runs = running(await world.pods(), lines)
  return look
}

/** What makes the partner files of this cluster those of main: a text for each new or changed file, null for one that is gone. Undefined: they are the same.
 *  A main without any partner file is an accident and no decision, so it changes nothing. */
export function partnersOnMain(files: Map<string, string>, here: Lines): Record<string, string | null> | undefined {
  const main = new Map([...files].filter(([name]) => /^partners\/[^/]+\.yaml$/.test(name)).map(([name, text]) => [name.slice('partners/'.length), text]))
  if (!main.size) throw new Error('there is no partner file on main, so the partners here stay as they were')
  const change: Record<string, string | null> = Object.fromEntries([...main].filter(([name, text]) => here[name] !== text))
  for (const name of Object.keys(here)) if (!main.has(name)) change[name] = null
  return Object.keys(change).length ? change : undefined
}

/** Every pod that runs a blocked image, by the name in its file or by what the node really fetched. */
export const running = (pods: Pod[], lines: Lines): Runs[] => pods.filter(pod => !['Succeeded', 'Failed'].includes(pod.status?.phase ?? '')).flatMap(({ metadata, spec, status }) => {
  const all = [spec.containers, spec.initContainers, spec.ephemeralContainers, status?.containerStatuses, status?.initContainerStatuses, status?.ephemeralContainerStatuses].flatMap(some => some ?? [])
  const images = new Set(all.flatMap(one => [one.image, one.imageID]).map(name => /@sha256:([0-9a-f]{64})$/.exec(name ?? '')?.[1]).filter(name => name !== undefined))
  return [...images].filter(image => image in lines).map(image => ({ namespace: metadata.namespace, pod: metadata.name, image: `sha256:${image}`, record: lines[image]! }))
})

/** What the monitoring reads. The alarms are in alarms/blocked.yaml. */
export function figures(look: Look): string {
  const one = (name: string, labels: Record<string, string>, value = 1) => `${name}${Object.keys(labels).length ? `{${Object.entries(labels).map(([key, text]) => `${key}=${JSON.stringify(text)}`).join(',')}}` : ''} ${value}`
  return [
    '# TYPE pave_blocked_lines gauge', one('pave_blocked_lines', {}, Object.keys(look.lines).length),
    '# TYPE pave_blocked_trouble gauge', ...(look.trouble ? [one('pave_blocked_trouble', { trouble: look.trouble.what })] : []),
    '# TYPE pave_blocked_image_runs gauge', ...look.runs.map(run => one('pave_blocked_image_runs', run)),
  ].join('\n') + '\n'
}
