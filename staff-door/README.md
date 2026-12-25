# staff-door

Asks everybody who opens a page for our own people: who are you? Then it lets in whoever may come, and tells the app who is there.

A page is for our own people when its app file says so, under `openTo`. A preview always is one.

```yaml
components:
  desk:
    openTo: [team/settlement]      # or [staff]: everybody of ours
```

## What an app gets

- Each call that arrives has the header `x-pavedroads-person: chloe-dubois`. Whatever somebody else wrote into this header is gone, here and at the public gateway.
- Nothing else about the person: no password, no pass of the sign-in, no list of teams.
- A form that somebody sends has to come from a page of the app itself. A button on another page does nothing.

## Who may come in

| The app file says | Who comes in |
|---|---|
| `staff`, or it is a preview | everybody who stands in a team of ours. A guest does not |
| `team/settlement`, or several teams | the people of these teams. Being an owner opens nothing here |

It reads this from the route that Pave makes out of the app file, every three seconds. Nothing that a browser sends counts. A route without the word, or two routes for one address that say two things, let nobody in.

## How it works

1. The private gateway asks this program before each call (`gateway/staff.yaml`). Only a 200 lets the call go on. No answer is a no.
2. Without a visit, a browser goes to the company sign-in and comes back to the very page it wanted. Everybody else reads one sentence with 401.
3. The sign-in knows one address of ours for each environment, such as `door.staff.production.pavedroads.localhost`. From there people go back to their page.
4. A visit is a signed cookie for one address. It holds the name and the teams, and lasts five minutes. Whoever is still signed in gets a new one without a question. So whoever leaves us or their team is out after five minutes.

Nothing is remembered here. Two copies know the same, and a restart signs nobody out.

| When | then |
|---|---|
| this program is down | 503, nobody comes in |
| the sign-in is down | whoever has a visit keeps it for five minutes, nobody new comes in, and the page says so |
| Kubernetes does not answer | the last list of pages counts |
| there is a mistake in `gateway/staff.yaml` | 500, nobody comes in |

**Signing out:** `/.pavedroads/sign-out` at each page.

**What does not work:** a page that asks its own app by script gets 401 after five minutes. It has to load itself again. And no app may be called `door`.

## Files

| File | What it does |
|---|---|
| `door.ts` | decides about each call |
| `pages.ts` | who may come to which page |
| `sign-in.ts` | speaks with the sign-in |
| `seal.ts` | signs what a browser gets |
| `words.ts` | what people read |
| `check/try.sh` | opens a practice page in the real cluster with and without a sign-in, or any page as an invented person |

Try it: `npm ci && npm test`, with Node 26. The tests play the gateway, the sign-in and the browsers.
