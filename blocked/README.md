# blocked

An image that Security blocks starts in no cluster any more, five minutes later at the most.

Security writes one line into `security-guardrails/blocked.yaml`, or Pave does it after "that was not me". Each cluster hears of it by itself: Flux fetches the file each minute, and this small program brings the new line into the list of its own cluster. A rule of Kubernetes itself compares every image with that list before it starts, in every namespace. So a block holds also while Pave, GitHub, Kyverno or this program is down.

**It only ever adds.** A list on `main` that is empty, broken, shorter or can't be fetched takes nothing away. It rings an alarm instead. A second rule makes sure of that: no program can take a line back, not even this one.

**It stops nothing.** An image that runs already goes on, and Security hears which program it is. They decide whether to pause it.

**It closes a partner too.** Where the way out to partners stands (`outward`), it brings `security-guardrails/partners` the same way, so an app or a partner that Security takes out of a file is out within five minutes. There a file may also go, because fewer files open less. When `main` has no partner file at all, it changes nothing.

## Ask whether it holds

Somebody from Platform, on the machine of the clusters: `blocked/ask sha256:<64 letters>`. It asks each cluster whether it would start this image, and says who runs it now. It starts nothing and changes nothing.

## Block by hand

For the hour in which Pave or GitHub is down. Somebody from Platform, on the machine of the clusters: `blocked/add sha256:<64 letters> R-1093`. It counts in the same second, in all three clusters. Then bring the same line onto `main` of `security-guardrails`, or an alarm asks after an hour why it stands only here.

## Take a line back

1. Two people take the line out of `security-guardrails/blocked.yaml`, one of them from Security.
2. Somebody from Platform, on the machine of the clusters: `blocked/lift sha256:<64 letters>`. While the line still stands on `main`, the command refuses.

## What is where

| File | What |
|---|---|
| `list.ts` | reads the list. One line that nobody can read, and the whole list counts as unread |
| `round.ts` | one round, every twenty seconds: what is new, what is gone, what still runs, and which partner files changed |
| `archive.ts` | takes the files out of what Flux fetched |
| `main.ts` | the calls to Kubernetes and Flux, and the figures for the alarms |
| `ask` | does each cluster refuse it, and who runs it now? |
| `add`, `lift` | the two steps by hand |
| `../programs/blocked.yaml` | the two rules, the list, and the four rights of this program |
| `../alarms/blocked.yaml` | when somebody is called |

Try it: `npm ci && npm test`. `node --test test/blocked.test.ts` in the folder above tries both rules with a real Kubernetes in a container, and needs Docker.

## What it does not see

- An image that is named by its version only, without a digest. In a cell of an app that is refused anyway. Among the parts of the platform it is not compared at the start, but Security hears it when it runs.
- A program that falls over in a pod that stands. Kubernetes starts it again without asking. It counts as "runs already", and Security has its name.
