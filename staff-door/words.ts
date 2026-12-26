// What people read here. Everything that is not ours goes through `safe`.
import { createHash } from 'node:crypto'
import type { Page } from './pages.ts'
import type { Person } from './sign-in.ts'

export type Words = { title: string, text: string[], line?: string, link?: { to: string, says: string }, more?: string }

const safe = (text: string): string => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const titled = (name: string): string => name[0]!.toUpperCase() + name.slice(1).replaceAll('-', ' ')
const handbook = process.env.HANDBOOK ?? 'https://pavedroads.github.io/company-handbook'

const STYLE = `:root{color-scheme:light dark;--back:light-dark(#f6f5f1,#14171a);--card:light-dark(#fff,#1b1f23);--line:light-dark(#e1dfd8,#2d3339);--ink:light-dark(#1c2226,#e8eaeb);--soft:light-dark(#59646c,#a0abb3);--link:light-dark(#17594f,#84cbc0)}
*{box-sizing:border-box}body{margin:0;background:var(--back);color:var(--ink);font:1.05rem/1.6 system-ui,sans-serif}
main{max-width:36rem;margin:12vh auto 3rem;padding:0 1.25rem}p{margin:.75rem 0}h1{font-size:clamp(1.5rem,1.2rem + 1.5vw,2rem);line-height:1.2;margin:0 0 1rem;text-wrap:balance}
code{display:block;overflow-x:auto;padding:.7rem 1rem;background:var(--card);border:1px solid var(--line);border-radius:.5rem;font:.95rem/1.5 ui-monospace,monospace}
a{color:var(--link);text-underline-offset:.2em}:focus-visible{outline:3px solid var(--link);outline-offset:3px;border-radius:4px}.more{margin-top:2rem;color:var(--soft);font-size:.9rem}`

export const pageHeaders = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  'content-security-policy': `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
}

export const html = ({ title, text, line, link, more }: Words): string => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)}</title>
<style>${STYLE}</style>
<main>
<h1>${safe(title)}</h1>
${text.map(t => `<p>${safe(t)}</p>`).join('\n')}${line ? `\n<code>${safe(line)}</code>` : ''}${link ? `\n<p><a href="${safe(link.to)}">${safe(link.says)}</a></p>` : ''}${more ? `\n<p class="more"><a href="${safe(more)}">More about this in the handbook</a></p>` : ''}
</main>
</html>
`
/** The same for a program: one sentence, and the page of the handbook. */
export const json = ({ title, text, more }: Words): string => JSON.stringify({ message: [`${title}.`, ...text].join(' '), page: more })

const no = (word: string): string => `${handbook}/no/${word}/`

export const notForYou = ({ who }: Page, person: Person, out: string): Words => {
  const link = { to: out, says: `You are not ${person.full}? Sign out` }, more = no('not-your-role'), teams = who.split('.').filter(one => one.startsWith('team-')).map(one => titled(one.slice('team-'.length)))
  if (who === 'staff') return { title: 'This page is for our own people', text: [`You are signed in as ${person.full}, and you stand in no team of ours.`, 'Ask whoever invited you. They can show you what you need.'], link, more }
  const all = new Intl.ListFormat('en').format(teams)
  return {
    title: `This page is for ${all}`,
    text: [`You are signed in as ${person.full}. Only the people of ${all} can open this page.`, 'Do you need it for your work? Ask one of them. They can show you what you need, or take you into their team:'],
    line: `pave team add ${person.name}`, link, more,
  }
}
export const nobodyOpened: Words = {
  title: 'Nobody has opened this page', more: no('not-found'),
  text: ['No app file opens this address for our own people. A new page needs a few seconds until it is here.', 'Is it yours? Then look at openTo in app.yaml. It has to say staff, or team/ and the name of a team.'],
}
export const signInFirst = (page: string): Words => ({ title: 'Sign in first', text: [`Open ${page} in a browser. It asks you who you are.`], more: no('sign-in-again') })
export const nothingWasSent = (page: string): Words => ({
  title: 'Your sign-in has ended', more: no('sign-in-again'), link: { to: page, says: 'Sign in again' },
  text: ['Nothing was sent, and nothing has changed.', 'Open the page below in a new tab, and it signs you in again. Then come back here and send it once more.'],
})
export const fromElsewhere: Words = { title: 'That came from another page', text: ['Nothing has changed. This app takes only what you press on its own pages. Open it, and press the button there.'], more: no('sign-in-again') }
export const noCookie = (page: string): Words => ({
  title: 'Your browser forgot the sign-in', more: no('sign-in-again'), link: { to: page, says: 'Try again' },
  text: ['Signing in needs a cookie for this address, and none came back. Allow cookies here, then try again.'],
})
export const tooLate = (page?: string): Words => ({
  title: 'This sign-in is over', more: no('sign-in-again'), ...(page ? { link: { to: page, says: 'Open the page again' } } : {}),
  text: ['It took too long, or it was used already. Open the page that you wanted once more.'],
})
export const noSignIn = (page: string): Words => ({
  title: 'The sign-in does not answer', more: no('our-turn'), link: { to: page, says: 'Try again' },
  text: ['It is not you. Until it is back, nobody new comes in here.', 'Try again in a minute.'],
})
export const signedOut: Words = { title: 'You are signed out', text: ['Pages for our own people that are still open somewhere forget you within five minutes.'] }
export const nothingHere: Words = { title: 'There is nothing here', text: ['This address only brings people back from the sign-in.'] }
