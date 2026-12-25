// Every script can be read by bash, says in its first lines what it is for, and has no trap that shellcheck knows.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { posix } from 'node:path'
import { test } from 'node:test'
import { files, root, text } from './files.ts'

const scripts = files.filter(file => /^#!.*\bbash/.test(file.text) || /^steps\/|^lib\.sh$/.test(file.path))
const run = (program: string, args: string[]) => spawnSync(program, args, { cwd: root, encoding: 'utf8' })

test('bash can read every script', () => {
  assert.ok(scripts.length > 30)
  for (const { path } of scripts) { const { status, stderr } = run('bash', ['-n', path]); assert.equal(status, 0, stderr) }
})

test('every script says what it does before it does something', () => {
  for (const { path, text } of scripts) assert.match(text.replace(/^#!.*\n/, ''), /^# \S.{15,}/, `${path} has no first sentence`)
})

test('whatever starts with #! may be started', () => {
  for (const { path, text } of files) if (text.startsWith('#!')) assert.ok(statSync(root + path).mode & 0o100, `${path}: chmod +x`)
})

test('up knows every step, and every step has a file with one function of its name', () => {
  const names = [...text('up').matchAll(/^(?:STEPS|ALONE)=\(([^)]*)\)/gm)].flatMap(hit => hit[1]!.split(' '))
  assert.deepEqual([...names].sort(), files.filter(file => file.path.startsWith('steps/')).map(file => file.path.slice(6, -3)).sort())
  for (const name of names) assert.match(text(`steps/${name}.sh`), new RegExp(`^${name}\\(\\) *[{(]`, 'm'), name)
  assert.equal(names.indexOf('rules'), [...text('up').matchAll(/^STEPS=\(([^)]*)\)/gm)][0]![1]!.split(' ').length - 1, 'the last check has to be the last step')
})

test('shellcheck finds nothing', { skip: run('shellcheck', ['--version']).status !== 0 && 'shellcheck is not on this computer' }, () => {
  const { stdout } = run('shellcheck', ['--shell=bash', '--severity=warning', '--exclude=SC1090,SC1091,SC2034,SC2154,SC2164', '--format=gcc', ...scripts.map(file => file.path)])
  assert.equal(stdout, '')
})

test('no script leans on a file that is not here', () => {
  for (const { path, text } of scripts.filter(file => file.path !== 'fetch')) {
    for (const [, name = ''] of text.matchAll(/ -f ((?:openriti|openbao|base|data|cilium|link|gateway|flux|alarms|rules\/kyverno)\/[\w.-]+\.yaml)/g)) assert.ok(files.some(file => file.path === name) || name === 'flux/controllers.yaml', `${path} names ${name}`)
  }
})

test('whoever runs a file of ours in a container hands in every file that it leans on', () => {
  const run: string[] = []
  for (const { path, text: script } of scripts) for (const line of script.replaceAll('\\\n', ' ').split('\n')) {
    const mounts = [...line.matchAll(/-v "\$PWD\/([\w./-]+):([\w./-]+)(?::ro)?"/g)], seen = new Set<string>()
    const here = (there: string) => mounts.filter(([, , to = '']) => there === to || there.startsWith(`${to}/`)).map(([, from = '', to = '']) => from + there.slice(to.length))[0]
    const look = (there: string, by: string): void => {
      const file = here(there); assert.ok(file && text(file), `${path}: ${by} asks for ${there}, and nobody hands it in`)
      if (seen.size < seen.add(there).size) for (const [, next = ''] of text(file).matchAll(/ from ["'](\.[^"']+)["']/g)) look(posix.join(posix.dirname(there), next), there)
    }
    const first = /"\$RUN_IMAGE" (\/[\w./-]+\.ts)/.exec(line)?.[1]
    if (first && here(first)) { look(first, 'the script'); run.push(`${path} ${first}`) }
  }
  assert.deepEqual(run, ['rules/up /rules/render.ts', 'steps/signed_store.sh /app/filler/fill-main.ts'])
})
