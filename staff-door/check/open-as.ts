// Opens a page for our own people as an invented person would, without a browser, in the real cluster. try.sh runs it, because it needs their seed.
import { readFileSync } from 'node:fs'
import { formOn, open } from '../../sign-in/check/sign-in-as.ts'
import { codeAt, standIn } from '../../sign-in/people/stand-in.ts'

const seed = readFileSync(process.env.SEED_FILE!, 'utf8').trim()
/** What a browser says about itself when somebody types an address. */
export const browser = { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none' }

/** Goes wherever it is sent, and on the way fills in the two forms of the sign-in. */
export async function openAs(name: string, address: string): Promise<{ status: number, text: string, at: string }> {
  const { password, secret } = standIn(seed, name)
  let page = await open(address, undefined, browser), at = address
  for (let n = 0; n < 15; n++) {
    if (page.to) { at = new URL(page.to, at).href; page = await open(at, undefined, browser) }
    else if (page.text.includes('kc-form-login')) page = await open(formOn(page.text, 'kc-form-login'), { username: name, password })
    else if (page.text.includes('kc-otp-login-form')) {
      page = await open(formOn(page.text, 'kc-otp-login-form'), { otp: codeAt(secret) })
      // A code counts once. If it was used a moment ago, the next one comes with the next half minute.
      if (!page.to) { await new Promise(done => setTimeout(done, 30_500 - Date.now() % 30_000)); page = await open(formOn(page.text, 'kc-otp-login-form'), { otp: codeAt(secret) }) }
    } else return { ...page, at }
  }
  throw new Error(`no end at ${at}`)
}

if (import.meta.main) {
  const [name, address] = process.argv.slice(2), { status, text } = await openAs(name!, address!)
  console.log(`${name}: ${status} ${text.replace(/<(style|script)[\s\S]*?<\/\1>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}`)
}
