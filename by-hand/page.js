const at = id => document.getElementById(id)
const text = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const bytes = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
const say = (what, no = false) => { at('says').textContent = what; at('says').className = no ? 'no' : '' }

async function ask(path, body) {
  const answer = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  const said = await answer.json()
  if (!answer.ok) throw new Error(said.message)
  return said
}

let ids = []
async function act(what, app) {
  try {
    if (!ids.length) throw new Error('Nobody has a key here yet. Below stands how to add one.')
    const { challenge } = await ask('/v1/ask', { do: what, app })
    say(what === 'back' ? `Every call of ${app} goes to the version before. Touch your key.` : `${app} ends, its data stays. Touch your key.`)
    const { id, response } = await navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: location.hostname, allowCredentials: ids.map(id => ({ type: 'public-key', id: bytes(id) })), userVerification: 'required', timeout: 120_000 } })
    say((await ask('/v1/do', { id, clientDataJSON: text(response.clientDataJSON), authenticatorData: text(response.authenticatorData), signature: text(response.signature) })).says)
    await show()
  } catch (error) { say(error.name === 'NotAllowedError' ? 'No touch, so nothing happened.' : error.message, true) }
}

function row({ app, canGoBack, use }) {
  const li = document.createElement('li'), name = document.createElement('b'), under = document.createElement('small')
  name.textContent = app
  const button = (label, what, off) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = what; b.disabled = off; b.setAttribute('aria-label', `${label} ${app}`); b.onclick = () => act(what, app); return b }
  under.textContent = use ? `${use.state === 'at work' ? 'At work' : `Is ${use.state}`}. ${use.who}, ${new Date(use.at).toLocaleString()}` : canGoBack ? '' : 'Holds no version to go back to right now'
  li.append(name, button('Go back', 'back', !canGoBack), button('Stop', 'stop', false), under)
  return li
}
async function show() {
  try {
    const { apps, keys } = await ask('/v1/apps')
    ids = keys
    at('apps').replaceChildren(...apps.map(row))
    if (!apps.length) say('No app runs in production.')
  } catch (error) { say(`Production does not answer: ${error.message}`, true) }
}

at('make').onclick = async () => {
  const name = at('name').value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return say('Write your GitHub name first.', true)
  try {
    const random = crypto.getRandomValues(new Uint8Array(32))
    const made = await navigator.credentials.create({ publicKey: { challenge: random, rp: { id: location.hostname, name: 'Emergency key' }, user: { id: new TextEncoder().encode(name), name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -8 }], authenticatorSelection: { userVerification: 'required', residentKey: 'discouraged' }, attestation: 'none', timeout: 120_000 } })
    at('line').hidden = false
    at('line').textContent = `"${name}": [{"id": "${made.id}", "key": "${btoa(String.fromCharCode(...new Uint8Array(made.response.getPublicKey())))}"}]`
    say('This is the public half. It is no secret.')
  } catch (error) { say(error.name === 'NotAllowedError' ? 'No touch, so no key was made.' : error.message, true) }
}
await show()
setInterval(show, 3_000)
