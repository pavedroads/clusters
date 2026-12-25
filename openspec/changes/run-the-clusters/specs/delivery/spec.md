# Spec Delta

## Purpose

How Git gets into the clusters, and what one person can do by hand when that way is broken.

## ADDED Requirements

### Requirement: Clusters follow Git

What a cell file on main of `platform-deployments` says SHALL be what runs. A change of it SHALL be noticed within a minute, and one by hand in a cluster put back within five. OpenRiti's own page only shows it. Only the shares of a release (`platform-pave/releases`) and previews (`platform-workflows/previews`) come from Pave instead. While Pave is down, a version that the owners brought in (`platform-deployments/cells`) SHALL get all calls once it is healthy.

#### Scenario: A change by hand

- **WHEN** Tom sets refunds in staging to three copies
- **THEN** within five minutes it has one copy again

### Requirement: A bad file stops nothing else

A file that can't be read or applied SHALL hold up only its own app and environment. A missing file, or an empty answer from Git, SHALL stop nothing: an app leaves a cluster only through `pave app retire`.

#### Scenario: One broken, one missing

- **WHEN** the file of refunds is broken, that of payouts is missing, and that of ledger is new
- **THEN** ledger gets it, the others run on, and Platform has an issue that names both

### Requirement: Rules and cluster parts are one signed package

The rules (`security-guardrails/rules`) and the parts of a cluster SHALL reach it as one signed package that `platform-clusters` builds, with a version (`platform-workflows/tool-release`) and a number: the next one after the newest in our store. No cluster SHALL fetch a lower one. Non-production takes it first. The other two SHALL follow after 30 healthy minutes, each with a permit. While Pave is down, a cluster SHALL take a package without a version, if a permit names its digest (`security-guardrails/approval`).

#### Scenario: A bad package

- **WHEN** a new package breaks calls in non-production
- **THEN** non-production puts back the one it had, and nobody can ask for this one in production

### Requirement: What only closes goes at once

A package that only blocks an image or closes a partner (`security-guardrails/rules`) SHALL be in every cluster within five minutes, also while Pave is down: then Security starts the build by hand. One person from Security is enough, and it does not wait in non-production. One that only opens a partner waits its 30 minutes there, but needs no second yes (`security-guardrails/partners`).

#### Scenario: Daniel blocks an image

- **WHEN** Daniel blocks an image of payouts at 22:10
- **THEN** by 22:15 no cluster starts it, and what runs goes on

### Requirement: By hand, by one person

While GitHub, Pave, the sign-in, OpenRiti or the platform cluster is down, one person on call SHALL be able to put an app in production back to one of its last two healthy versions, or stop it. Their emergency key does nothing else, needs a touch each time, and ends when they leave. Every use SHALL call Security, and production still checks the permit. Afterwards delivery SHALL leave that app alone until Git says the same.

#### Scenario: Chloe at night

- **WHEN** the platform cluster is down, refunds v1.2.0 fails, and Chloe goes back with the emergency key
- **THEN** v1.1.0 runs again, and Security learns who did it

#### Scenario: The key in wrong hands

- **WHEN** somebody uses that key to read a secret or start a new version
- **THEN** production refuses, and Security is called
