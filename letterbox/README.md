# letterbox

Brings a secret value to its shelf, without anybody reading it on the way.

`pave secret set` seals the value on the laptop. Pave carries it and can't open it. The letterbox runs in the cluster where the value is needed, one for each environment. Every five seconds it asks Pave for letters, opens each with a key that never leaves its cluster, and puts the value on the shelf of that environment.

In production it opens a letter only with a permit that the approval machine signed for exactly this value: this app, this secret, this sealed text, at most ten minutes ago. So whoever holds Pave can neither read a secret nor set one.

| File | What |
|---|---|
| `seal.ts` | sealing and opening. The command `pave` has a copy of this file |
| `agreed.ts` | does the permit fit this letter? |
| `round.ts` | fetch, open, put away, tell Pave |
| `keys/` | the public half of each key. They are built into the command |
| `up` | makes the keys, and hands each private half to its cluster |

Try it: `npm ci && npm test`. The tests play Pave, the store of secrets and the approval machine.

A letter waits while Pave or the store of secrets is silent. A letter that is refused gets one sentence in the run record, which says what to do. No value ever stands in a line or a record.
