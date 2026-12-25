# Spec Delta

## Purpose

A small virtual machine of its own, owned by Security. It holds three keys: for permits, for what `pave-approval` asks Pave, and for its App on GitHub. Who must say yes: `security-guardrails/approval`.

## ADDED Requirements

### Requirement: It shares nothing with the clusters

`pave-approval`, the key service and the check from outside SHALL run on this machine, and nothing else. No account, key or password of a cluster SHALL open it, and it holds none that opens a cluster.

#### Scenario: Somebody holds the platform cluster

- **WHEN** somebody who controls the platform cluster tries every key they find there
- **THEN** none opens this machine, and they can sign no permit

### Requirement: It asks, and answers only people

The machine SHALL ask others for what it needs, and put each permit into our store, but give one for a secret to Pave. Only the approval page SHALL answer, for people in a browser.

#### Scenario: Every door is tried

- **WHEN** Daniel tries all its ports from the clusters
- **THEN** nothing answers

### Requirement: Two people change its programs

A new version of its own programs SHALL never come in by itself: one person from Security and one from Platform bring it in, at its console.

#### Scenario: Somebody holds GitHub

- **WHEN** a changed `pave-approval` gets into main of `security-guardrails`, and our own build signs it
- **THEN** the machine still runs the old one

### Requirement: A key signs, and never leaves

Nobody, not even `pave-approval`, SHALL be able to read a key. It asks the key service to sign, for its own purpose only, and each signature is written down.

#### Scenario: A break-in at pave-approval

- **WHEN** somebody who controls `pave-approval` asks for the key itself
- **THEN** the key service refuses, so they can sign nothing more once they are thrown out

### Requirement: Two people open it by hand

When `pave-approval` can't do its work, the key service SHALL open at the console for one hour, to one person from Security and one from Platform together, each with a second factor. Both names stand on everything they sign. While only Pave is down, the page is enough (`security-guardrails/approval`).

#### Scenario: The sign-in is down

- **WHEN** Daniel and Tom open it for a fix of payouts
- **THEN** they can sign the permit for that one image, and an hour later nothing more

### Requirement: It watches Pave, GitHub and the clock

A change on main of `platform-deployments` that is not Pave's SHALL call Security within a minute (`platform-deployments/cells`). Every hour the machine SHALL ask GitHub how each timed run ended, and tell Platform after two hours without a good end. It SHALL compare its signatures with the run records, once Pave is there: one without a record calls Platform, because the key is Security's. It signs nothing while its clock and GitHub's are two minutes apart.

#### Scenario: A signature nobody asked for

- **WHEN** a permit for payouts was signed at 04:10, and no run record knows it
- **THEN** by 05:10 Platform is told which app and image

### Requirement: A lost machine is not the end

The machine SHALL be made again from Git and from a sealed copy of its key service, which only two people together can open. Until then nothing new reaches production, and what runs goes on.

#### Scenario: The machine is thrown away

- **WHEN** Amara and Elin make it again
- **THEN** permits from before are still good, and a new yes gives a new one
