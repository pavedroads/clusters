# clusters

Three clusters and an approval machine, built from Git.

Everything that has to run before the first app can: one cluster for the platform itself, one for development and staging, one for production. Beside them stand our own stores of images and files, and one door for every name. On its own machine, out of reach of all three, a yes becomes a signature.

It is made for Platform. Nobody who writes an app needs it: they use the portal, or the command `pave`.

## Try it

You need a Linux computer with Docker, `/dev/kvm`, 26 GB of free memory, 60 GB of free disk, and an hour. Nothing is installed on it, and what runs there goes on.

```
machine/machine up                       # two virtual machines behind walls, about 3 minutes
machine/machine bring                    # this repository into the machine of the clusters
machine/machine ssh clusters /srv/clusters/up      # everything else. The images of the makers take the longest
machine/machine ssh clusters /srv/clusters/check   # "ok" or "BAD" in front of each line
```

Then open <http://pavedroads.localhost:7080> on that computer. From another one, first: `ssh -N -L 7080:127.0.0.1:7080 that-computer`.

Something you want different on your computer goes into `~/pavedroads/settings`, see [settings.example](machine/settings.example). `machine/machine` without a word names all it can do.

**Everything is down, and you sit at the computer of the demo?** The folder `machine/` lies there in `~/pavedroads/machine`. `cd ~/pavedroads/machine && ./machine` says what it can do, `./machine restart clusters` switches the three clusters off and on. Four minutes later everything runs again, and nobody has to touch it. Inside the machine, this repository lies in `/srv/clusters`.

`./up` can run as often as you like: what is as it should be stays as it is. `./up steps` names the steps, and `./up signals link` runs only two of them. `./down` takes everything away again.

No computer for that? `npm ci && npm test` looks at every file here, with Node 26, in half a minute. The checks of the alarms need Docker too.

## What is where

| Folder | What it is |
|---|---|
| `machine/` | the two virtual machines, their walls and the one port |
| `up`, `steps/` | what makes the clusters, one file for each step |
| `check`, `measure`, `power`, `down` | look at it, measure it, switch it off and on (`./power sizes`: give each node the memory of `sizes.list` while it runs), take it away |
| `settings.env`, `sizes.list` | what somebody may decide, and who may take how much memory |
| `charts.list`, `tools.list`, `stores/images.list` | what others built, each with the checksum of its maker |
| `k3d/`, `base/`, `cilium/`, `gateway/`, `dns/`, `door/` | the clusters and their network |
| `openriti/`, `link/`, `openbao/`, `data/` | the engine, its links to the clusters, secret values, databases |
| `sign-in/` | the company sign-in, and who may do what in it |
| `stores/` | our stores of images, and the program that brings our own images with their proofs |
| `delivery/` | what Flux fetches from Git, and where an app can run |
| `programs/` | our own programs, one file each, with exactly the rights it needs |
| `alarms/` | when an alarm rings. `alarms/try` breaks one harmless thing in production, waits for its alarm, and mends it |
| `copies/` | brings the copy of a database back beside the first one, compares every table, and says how long it took |
| `rules/` | the last check before a program starts |
| `letterbox/`, `outward/`, `look/`, `look-door/`, `by-hand/`, `blocked/`, `staff-door/`, `agents/` | small programs of ours that run in the clusters, each with a README |

## How a change gets in

A pull request, its checks, a yes from a second person, and Pave makes the version. On the machine `./up` with the steps that changed brings it in, and `./check` looks at the result.

**The spec** says what this repository promises: [why and what](openspec/changes/run-the-clusters/proposal.md), [how](openspec/changes/run-the-clusters/design.md), [what is done and what is not](openspec/changes/run-the-clusters/tasks.md).

This repository belongs to Platform. It is one of several that make up [Paved Roads](https://github.com/pavedroads), a small and complete example of a developer platform. Licence: [MIT](LICENSE).
