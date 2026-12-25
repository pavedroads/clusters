# outward

The one way out to a partner. No other program of ours reaches another company.

An app that names a partner under `calls` finds its address in a setting, such as `BANK_URL`. Behind it stands this program. For each call it asks three things:

1. **Who is calling?** The cluster answers that. What the caller says about itself does not count.
2. **Is the partner open to this app, here?** That stands in `partners/<name>.yaml` of [security-guardrails](https://github.com/pavedroads/security-guardrails).
3. **May this data leave us?** Only the words under `sends` in the same file.

A no is one sentence that says how to ask: "bank is not open to refunds. Ask Security: pave partner request bank --app refunds". When Security takes an app or a partner out of the file, the way closes by itself, within five minutes: each cluster fetches the files each minute (`blocked`), and here they are read anew. A partner that is new needs one step on the machine of the clusters, `./up partners`, because it gets an address of its own.

A word that is not in the file is refused, however deep it lies. Four words go everywhere, because they say nothing about a person: `reference`, `currency`, `day`, `payouts`.

**Our partners are pretend ones,** because our firm is invented. The program plays them, and says so in the header `x-pretend`. Every call shows `Authorization: Bearer <key>`, every POST an `Idempotency-Key`. Money is a whole number of pence.

| Partner | Call | Answer |
|---|---|---|
| card-processor | `POST /charges {"amount", "currency", "token", "reference"}` | 201 `{"charge": "ch_…", "state": "taken"}`. `declined` for `tok_declined_…`, two seconds later for `tok_slow_…` |
| card-processor | `POST /refunds {"amount", "currency", "token": "ch_…", "reference"}` | 202 `{"state": "pending"}`. Five seconds later it calls the app |
| bank | `POST /payout-files {"day", "payouts": [{"business-name", "account", "amount"}]}` | 202 `{"taken": 2}` |
| bank | `GET /balance` | `{"balance", "currency", "at"}`: charges, minus refunds, minus payouts, for each environment |
| identity-check | `POST /checks {"name", "address", "company-number"}` | `{"state": "real"}`, or `not-found` when the number ends in 9 |

- The same `Idempotency-Key` gives the same answer (200 instead of 201), and no money moves twice. With another body it is 409.
- **The later call** of the card processor goes to `POST /callbacks/card-processor` at the public address of the app: `{"reference": "ref_…", "state": "paid"}`, or `failed` when the amount ends in 13. The header is `Partner-Signature: t=<seconds>,v1=<HMAC-SHA-256 of "<t>.<body>" with the key of the app, in hex>`. When nobody answers, it tries again until the signature is five minutes old.
- A no: 401 no key or one with less than 16 letters, 400 a call that makes no sense, 403 not open, 422 a word too many, 503 the partner is down, or we can't see yet who calls: a program that has just started waits a second and asks again.
- Sums, answers and replies stand in one file (`books.ts`), so a restart changes nothing. The key of an app is never written down.

A real partner needs one more part: the call goes on to the address in the file. That part is not built.

Try it: `npm ci && npm test`. For a drill, take a partner down: `kubectl -n outward create configmap down --from-literal=card-processor=yes`, and delete it afterwards.

Every call leaves one line: which app, which partner, which words, never a value.
