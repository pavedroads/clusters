# Spec Delta

## Purpose

The two sealed virtual machines that carry the demo on one computer.

## ADDED Requirements

### Requirement: Two virtual machines, nothing installed

The three clusters SHALL run in one virtual machine (22 GB of memory, 12 threads) and the approvals in a second (2 GB, 2 threads). The computer needs Linux, Docker and KVM, and nothing SHALL be installed on it.

#### Scenario: A computer in use

- **WHEN** Tom starts the demo where somebody else's containers run
- **THEN** they go on, and no program was added

### Requirement: What they reach, and what never

Both SHALL reach the internet, but never the computer below or the network around it. The approvals may also use our own door and our store. The clusters MUST NOT reach the approvals. These walls stand outside the virtual machines, and without them neither starts.

#### Scenario: Out of a cluster

- **WHEN** somebody breaks out of a program, and looks for the key service and the network around the computer
- **THEN** nothing answers, while GitHub does

### Requirement: One door, on the computer itself

Every page SHALL stand behind one door: port 7080 on the computer itself, open to no network. The names are `portal.`, `api.`, `login.`, `openriti.` and `approve.pavedroads.localhost`, and `<app>.development.`, `<app>.staging.` and `<app>.production.`. `pavedroads.localhost` alone leads to all of them. Only `approve.` leads to the approvals, so no cluster can pretend to be that page.

#### Scenario: Ines looks at staging

- **WHEN** Ines comes through SSH, and opens `http://merchant-app.staging.pavedroads.localhost:7080`
- **THEN** merchant-app answers, and the browser warns of nothing

### Requirement: The key to the door opens only the door

From another computer people come through SSH, with a key that SHALL open this one door: no shell, no file, no other port. Only whoever looks after the computer SHALL start a container on it, because that is enough to read both virtual machines and the key for permits.

#### Scenario: An agent on Leila's laptop

- **WHEN** an agent there uses Leila's key to ask for a shell, a file or another port
- **THEN** it gets none, and Leila still opens the portal

### Requirement: One command up, one command down

One command SHALL make everything from the files of `platform-clusters`. A second run changes only what differs. Another command SHALL switch everything off, and keep the data unless somebody wants it gone. The address SHALL be one setting. A check compares every file with it.

#### Scenario: Taken away for good

- **WHEN** Mateo takes the demo away with its data
- **THEN** nothing of ours is left, and what ran beside it still runs

### Requirement: Back by itself after a restart

When the computer restarts, each virtual machine SHALL stop properly, and then everything SHALL come back by itself, with its data.

#### Scenario: New security updates

- **WHEN** the computer restarts at night
- **THEN** 15 minutes later every page and app answers, and no run record is missing

#### Scenario: Both nodes of production come back

- **WHEN** production switches off, and its first node ends before the second
- **THEN** nothing moves to the second one, and after the start each node carries what it carried before

### Requirement: The size is a list

A list SHALL say how much memory each piece needs. A check SHALL refuse a list whose pieces together need more than the machine has: 22 GB for the clusters and what stands beside them. That is room for our five apps in Node: two copies of each and two releases at once in production, three apps at once in development. A piece that wants more than its line SHALL stop alone.

#### Scenario: Room for more lines

- **WHEN** Elin gives the log lines 1 GB more, and the list gives away more than there is
- **THEN** the check refuses, and names the largest pieces

### Requirement: Production is the last to give memory back

The places together MAY take a little more than the machine has, because not all of them start a second version in the same minute. The list SHALL say how much, and the check SHALL refuse more than that. When the machine is full all the same, production SHALL be the last to give memory back.

#### Scenario: Everybody wants memory at once

- **WHEN** the machine is full, and a second portal starts beside the first
- **THEN** the other two clusters read their files from the disk again, and production goes on as before
