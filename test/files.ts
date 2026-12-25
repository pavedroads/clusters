// Every file of this repository, as the checks see it: without what was fetched and without the folders with a check of their own.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseAllDocuments } from 'yaml'

export const root = fileURLToPath(new URL('..', import.meta.url))
export type File = { path: string, text: string }

export const files: File[] = execFileSync('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n')
  .filter(path => path && !path.startsWith('openspec/') && !path.endsWith('package-lock.json') && !path.startsWith('test/'))
  .flatMap(path => { try { return [{ path, text: readFileSync(root + path, 'utf8') }] } catch { return [] } })      // a file that was just taken away is still on the list
export const text = (path: string): string => files.find(file => file.path === path)?.text ?? ''

/** The Kubernetes objects of a file. */
export const objects = (file: File): any[] => parseAllDocuments(file.text).map(one => { if (one.errors.length) throw new Error(`${file.path}: ${one.errors[0]?.message}`); return one.toJS() }).filter(Boolean)
/** Every value of a key, however deep it stands. */
export const every = (value: any, key: string): any[] => Array.isArray(value) ? value.flatMap(one => every(one, key))
  : value && typeof value === 'object' ? Object.entries(value).flatMap(([name, one]) => [...(name === key ? [one] : []), ...every(one, key)]) : []
