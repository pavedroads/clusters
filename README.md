# platform-clusters

Three clusters and an approval machine, built from Git. What it promises, and how far it is: [the spec](openspec/changes/run-the-clusters/proposal.md), and [what is done and what is not](openspec/changes/run-the-clusters/tasks.md).

Everything that has to run before the first app can: one cluster for the platform itself, one for development and staging, one for production. Beside them stand our own stores of images and files, and one door for every name. On its own machine, out of reach of all three, a yes becomes a signature.

It is made for Platform. Nobody who writes an app needs it: they use the portal, or the command `pave`.

## Try it

You need a Linux computer with Docker and its `compose`, `rsync`, `curl`, an SSH client, `/dev/kvm`, 26 GB of free memory, 60 GB of free disk, and an hour. The two virtual machines have 14 threads together, and nobody has tried it on a computer with fewer. Nothing is installed on it, and what runs there goes on.

```
mkdir -p ~/pavedroads/keys && cp ~/.ssh/id_ed25519.pub ~/pavedroads/keys/owner.pub      # your own public key: only you can open the spare copy of the next one
machine/machine key init                 # once: the key that opens the key service of the approval machine. Keep what it prints
machine/machine up                       # two virtual machines behind walls, about 3 minutes
machine/machine bring                    # this repository into the machine of the clusters
machine/machine ssh clusters /srv/clusters/up      # everything else. The images of the makers take the longest
machine/machine ssh clusters /srv/clusters/check   # "ok" or "BAD" in front of each line
```

Then open <http://pavedroads.localhost:7080> on that computer. From another one, first: `ssh -N -L 7080:127.0.0.1:7080 that-computer`.

Two things are not there yet, because they are yours to bring:

- **The program of the approval page** lives in [security-guardrails](https://github.com/pavedroads/security-guardrails), folder `approval/`. Bring that repository onto the approval machine, and start `approval/up VERSION` there as root. Until then its link on the entrance page answers nothing.
- **Your own key for permits.** `rules/trust/permit.pub` and `approval.jwks.json` are the public halves of our approval machine. The key service of yours prints its own two at its first start: put them there, then `./up programs`, and the last check believes your yes and not ours.

What nobody can do with it yet:

- Go back by hand while Pave is down. The way is there and was tried with a key that a program held, but no person has such a key.
- Lose the disk and keep the data. The copies of the databases lie outside the clusters, and on the same disk.
- Trust these lines on another computer. Nobody has followed them on a second one.

Something you want different on your computer goes into `~/pavedroads/settings`, see [settings.example](machine/settings.example). `machine/machine` without a word names all it can do.

**Everything is down, and you sit at the computer of the demo?** The folder `machine/` lies there in `~/pavedroads/machine`. `cd ~/pavedroads/machine && ./machine` says what it can do, `./machine restart clusters` switches the three clusters off and on. Customers can pay again after three and a half minutes, everything runs after five, and nobody has to touch it. Inside the machine, this repository lies in `/srv/clusters`.

**The rules of the last check were just changed, and now nothing starts any more?** In `/srv/clusters` type `rules/up back production` (or `nonprod`, or `platform`). The rules of before stand there again within seconds, the check stays on the whole time, and what was refused starts by itself. It needs neither GitHub nor a program that would have to start first. Only when Kyverno itself is dead, `rules/up off production` opens the cluster, also for what nobody signed, and `rules/up on production` closes it again.

**A database is lost?** Take a breath, the copies lie outside the clusters. In `/srv/clusters` type `copies/back`: it lists every database that has copies and says which one is lost. It changes nothing. The page for that day is [copies/README.md](copies/README.md).

`./up` can run as often as you like: what is as it should be stays as it is. `./up steps` names the steps, and `./up signals link` runs only two of them. Only one `./up` runs at a time.

The last step, `rules`, switches the last check on: from then on only signed programs start. It looks first, and refuses nothing as long as something that runs could not start again. `rules/up try` shows that at any time before.

| To take it away | What stays | What is lost |
|---|---|---|
| `./down` | the keys (`/srv/secrets`), the copies and files of apps (`/srv/files`), our images with their permits (`/srv/signed-store`). `./up` makes the clusters again with them | what stands only on the disks of the clusters: the values in OpenBao, so also the key of the App `pave`, the lines and figures, and of every database the last minutes. `./up` brings Pave's and that of the sign-in back from their copies. Those of the apps need one line each: `copies/back` |
| `./down --with-data` | the images that others built (`/srv/store`), because it takes long to fetch them again | everything else. Nobody can bring it back |

No computer for that? `npm ci && npm test` looks at every file here in about two minutes. It needs Linux with Git, Node 26, `jq` and an SSH client. The checks of the alarms and of the last check need Docker too.

## What is where

| Folder | What it is |
|---|---|
| `machine/` | the two virtual machines, their walls and the one port |
| `up`, `steps/` | what makes the clusters, one file for each step |
| `check`, `measure`, `power`, `down` | look at it, measure it, switch it off and on (`./power sizes`: give each node the memory of `sizes.list` while it runs. `./power files` runs all the time, and keeps the memory of production for production), take it away |
| `settings.env`, `sizes.list` | what somebody may decide, and who may take how much memory |
| `charts.list`, `tools.list`, `stores/images.list` | what others built, each with the checksum of its maker |
| `k3d/`, `base/`, `cilium/`, `gateway/`, `dns/`, `door/` | the clusters and their network |
| `openriti/`, `link/`, `openbao/`, `data/` | the engine, its links to the clusters, secret values, databases |
| `sign-in/` | the company sign-in, and who may do what in it |
| `stores/` | our stores of images, and the program that brings our own images with their proofs. An app lies there under its one name: what GitHub has under `product-api-payments` lies here as `pavedroads/payments` |
| `delivery/` | what Flux fetches from Git, and where an app can run |
| `programs/` | our own programs, one file each, with exactly the rights it needs |
| `alarms/` | when an alarm rings. `alarms/try` breaks one harmless thing, waits for its alarm, and mends it |
| `copies/` | `copies/back` brings a lost database back. `copies/try` brings a copy back beside the first one and compares every table. `copies/now` makes a whole copy at once |
| `rules/` | the last check before a program starts. `rules/up` without a step runs all, `rules/up back CLUSTER` brings the rules of before back |
| `words.js`, `COPIES` | the names of apps and of their repositories, the same words as everywhere at Paved Roads, and the list of the files here that belong to another repository |
| `letterbox/`, `outward/`, `look/`, `look-door/`, `by-hand/`, `blocked/`, `staff-door/`, `agents/` | small programs of ours that run in the clusters, each with a README |

## How a change gets in

A pull request, its checks, a yes from a second person, and Pave makes the version. (A person made the first one by hand.) On the machine `./up` with the steps that changed brings it in, and `./check` looks at the result.

**The spec** says what this repository promises: [why and what](openspec/changes/run-the-clusters/proposal.md), [how](openspec/changes/run-the-clusters/design.md), [what is done and what is not](openspec/changes/run-the-clusters/tasks.md).

This repository belongs to Platform. It is one of several that make up [Paved Roads](https://github.com/pavedroads), a small and complete example of a developer platform. Licence: [MIT](LICENSE).
