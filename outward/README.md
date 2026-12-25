# outward

The one way out to a partner. No other program of ours reaches another company.

An app that names a partner under `calls` finds its address in a setting, such as `BANK_URL`. Behind it stands this program. For each call it asks three things:

1. **Who is calling?** The cluster answers that. What the caller says about itself does not count.
2. **Is the partner open to this app, here?** That stands in `partners/<name>.yaml` of [guardrails](https://github.com/pavedroads/guardrails).
3. **May this data leave us?** Only the words under `sends` in the same file.

A no is one sentence that says how to ask: "bank is not open to refunds. Ask Security: pave partner request bank --app refunds". When Security takes an app or a partner out of the file, the way is closed about a minute later.

**Our partners are pretend ones,** because our firm is invented. The program answers in their place, and says so in every answer:

| Call | Answer |
|---|---|
| `POST /<anything>` with JSON | 201 `{"id": "…", "state": "accepted", "pretend": true}`. The same `Idempotency-Key` gives the same `id`, so nothing is paid twice |
| `GET /<anything>/<id>` | 200 `{"id": "…", "state": "done"}` |

A partner with `calls: [refunds]` also answers two seconds later: `POST /callbacks/<partner>` at the public address of the app, signed in `x-signature` with HMAC-SHA-256 over the text. The key is the one that the app showed as `Authorization: Bearer <key>`.

A real partner needs one more part: the call goes on to the address in the file. That part is not built.

Try it: `npm ci && npm test`. For a drill, take a partner down: `kubectl -n outward create configmap down --from-literal=card-processor=yes`, and delete it afterwards.

Every call leaves one line: which app, which partner, which words, never a value. `outward/up` brings the partner files into the clusters.
