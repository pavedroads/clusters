# agents: where the tasks of our agents run

An agent of ours gets no computer of its own. For each task it gets a workspace: one pod, made for this task, shut from all sides, and thrown away afterwards.

Every five seconds a small program here, the place, asks Pave which tasks are open. Nothing calls into it. For each open task it starts one pod with the name of the task, at most two at once. The others wait, and their time does not run.

| File | What |
|---|---|
| `round.ts` | which tasks begin, which go on, and which workspace goes away |
| `kube.ts` | the four calls to Kubernetes that this needs |
| `main.ts` | asks Pave, and looks up the numbers of the two doors for a task that can look up no name |
| `../programs/agents.yaml` | the two namespaces, the one form of a task, the walls, and our door to the model |

What a task can't do, and who holds it to that:

- **Reach anything but Pave and our door to the model.** Walls of the cluster. Before a task begins, the program `walls` of [agents](https://github.com/pavedroads/agents) tries every other way from inside the same pod. One way is open? Then the task does not begin.
- **Look up a name.** It has no name server. It gets two numbers and no more.
- **Do anything in Kubernetes.** Its account has no right, and it holds no pass for Kubernetes. Its two passes are good for ten minutes, one for Pave and one for our door to the model, and both name this task.
- **Stay.** After 35 minutes Kubernetes ends it, whatever it does. Its own limit is 30.

And what the place can't do: it starts pods in `agent-tasks` only, and there Kubernetes compares each one with the one form. Another image, another command, another setting, one more file: refused. So whoever takes over the place can start a task of ours, and nothing else.

Try it: `npm ci && npm test`. The tests play Pave and the cluster.
