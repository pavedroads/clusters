// For the test of the whole program: GitHub's two addresses answer from a file, and nothing else goes out.
import { readFileSync } from 'node:fs'
const real = globalThis.fetch, sha = 'a'.repeat(40)
globalThis.fetch = (async (url: any, options: any) => {
  if (String(url).startsWith('https://github.com/')) return new Response(`001e# service=git-upload-pack\n0000${sha} refs/heads/main\n`)
  if (String(url).startsWith('https://codeload.github.com/')) return new Response(readFileSync(process.env.ORG_TGZ!))
  if (!String(url).startsWith('http://127.0.0.1:')) throw new Error(`the tests must not go out: ${url}`)
  return real(url, options)
}) as any
