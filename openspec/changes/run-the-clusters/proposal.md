# Proposal

## Why

Teams need a place for their apps where a mistake or a break-in in one spot stays there. OpenRiti gives a strong engine, but it leaves the way out open, lets its link read every secret, and starts any program it is given.

## What Changes

- Two sealed virtual machines on one computer, made with one command, no open port
- Three clusters in the first, split by how much we trust them
- The key for permits in the second, which also watches us from outside
- Clusters that follow `platform-deployments` by themselves, and take rules and their own parts only as one signed package
- A last check at every start: did we build it, did somebody say yes here
- Walls that start closed, and open one way when both app files agree
- Lines, figures and traces from the first start, without personal data
- One alarm for each component, one rota, and one plug for a phone service

## Capabilities

### New Capabilities

- `demo-machine`: the two virtual machines, their walls, one door, the list of sizes
- `three-clusters`: what runs where, what goes on without one, our own images, copies and drills
- `delivery`: how Git gets in, and how one person goes back or stops an app by hand
- `last-check`: what may start, in every cluster and in production
- `app-network`: closed walls, three gateways, calls counted and shared out
- `signals`: lines, figures and traces, who may read them and for how long
- `alarms`: when a person is called, who, and how
- `approval-machine`: `pave-approval`, the key service, the check from outside

### Modified Capabilities

None. This is the first change.

## Impact

- It leans on `platform-workflows/app-build` for signatures, `security-guardrails/rules` and `security-guardrails/approval` for rules and permits, `company-specs/cell-file` and `platform-archetypes/component-types` for what a cell is.
- `platform-deployments`, `platform-cli/releases`, `security-scanning/look` and every app lean on it.
- The demo needs one computer with Linux, Docker and KVM, and besides GitHub no outside service.
- Two of four proofs have passed. The other two come first (`tasks.md`).
