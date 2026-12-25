# look

A look inside a running app, for one hour, after somebody agreed to it. There is no shell in our programs. This is what people get instead.

The tool starts beside the running program, as one more container in the same pod. It knows a few words:

| Word | What it shows |
|---|---|
| `state` | all of the following at once |
| `health` | what the app says at `/health` and `/ready` |
| `memory` | memory and its limit, threads, open files, since when it runs |
| `connections` | where it listens, and whom it speaks to, by the names in its settings |
| `files` | what it wrote into `/tmp`: names and sizes, never what stands in them |
| `settings` | the names in the app, and the values of those that its `app.yaml` calls `settings`, with the few that the platform adds. Every other value is hidden, whatever its name is. All are hidden when nobody can read the `app.yaml` |
| `lines` | that is `pave app logs`: a program can't read the lines of another one |
| `end` | ends the look |

It changes nothing. Each word that somebody types becomes a line in the log. **It ends by itself**, at the time in its name, and at the latest after one hour. The app runs on.

**It takes about 35 MiB of the app's own memory**, because Kubernetes counts it to the same pod. An app that stands less than 50 MiB below its limit can be ended by a look, so give it more memory first.

**How it is started** (Pave does it, with `pods/ephemeralcontainers`):

```yaml
name: look-1798170000                # the end in seconds, the same as in the permit
image: <our store>/look@sha256:…
targetContainerName: main            # or it does not see the program
stdin: true
securityContext: {runAsNonRoot: true, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: [ALL]}}
```

No command, no setting and no file may be added: the last check refuses them, and it asks for a permit that names person, app and end (`rules/templates/sec-01-look.yaml`). Then attach to it, or ask one word: `node main.ts settings`.

The tool runs as the same user as our apps, 65532. An app that runs as somebody else stays closed to it.

Try it: `npm ci && npm test`.
