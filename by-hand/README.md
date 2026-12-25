# by-hand

The emergency key. For the night when Pave, GitHub, the sign-in, OpenRiti or the platform cluster does not answer, and an app in production is broken.

One person opens http://by-hand.production.pavedroads.localhost:7080, presses a button and touches their key. The way there needs only the door and the production cluster.

| Button | What happens |
|---|---|
| Go back | the version before gets as many copies as the bad one had, then every call, then the bad one stops, with every component that only it has |
| Stop | nothing of the app runs. Its data stays |

It can do nothing else. It starts no new version, reads no secret, and works on the cells of apps in production only. Three things hold that: this program knows two acts, its role in Kubernetes has no other right, and the rule `by-hand-only-cells` refuses everything outside a cell. The last check still looks at every program that starts.

- **The newest touch counts.** Stop works also while the app is still going back.
- **Each act needs a touch** and the PIN of the key. The question that the key signs names the act and the app, counts once, and ends after two minutes.
- **The delivery leaves the app alone** from then on. The cell has the mark `pavedroads.dev/by-hand: <name>`, and the rule `left-alone` keeps OpenRiti's link out. Once a minute the program reads the cell file of the app in `platform-deployments`. When it names the version that runs here, or says `paused`, the mark goes and the delivery goes on. While GitHub is down the mark stays. If it stays after that too, Platform takes it away: `kubectl label namespace <cell> pavedroads.dev/by-hand-`.
- **Security is called for every use and every refused try.** Both stand at `/v1/uses`, open to everybody, and in lines that begin with `EMERGENCY KEY`. The last ten uses of each app stay on its cell. The refused tries are gone when this program starts anew, and the lines are not. The check on the approval machine reads that address.
- **When the version before does not start**, no call is moved, and the page says so.

**A key for a new person on the rota.** On a quiet day they open the page, make their line under "I have no key here yet", and ask for it in `programs/by-hand.yaml`. Two people agree, one of them from Security. Whoever leaves us loses the line with the same request as their account.

`touch.ts` checks the key (WebAuthn, with Node's own crypto), `cells.ts` does the two acts, `kube.ts` speaks to Kubernetes. No package from outside. Try it: `npm ci && npm test`, with a pretend Kubernetes and a key made of code.
