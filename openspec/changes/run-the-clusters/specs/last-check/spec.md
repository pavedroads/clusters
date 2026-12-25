# Spec Delta

## Purpose

The lock in front of every start, inside the cluster. It asks whether we built this, and in production whether somebody said yes to it here. The proofs stand in `specs/evidence`.

## ADDED Requirements

### Requirement: Only what we built starts

In every cluster, whenever a program starts or its image changes, the image SHALL carry our build record: made from main of the app's own repository, by a version of the shared build that stands in `guardrails/build-versions.yaml`. Anything else is refused, with rule SEC-01 and the reason. An image from a pull request starts only in its preview (`workflows/previews`), one in `guardrails/blocked.yaml` nowhere, and a copy as said below.

#### Scenario: Pushed by hand, or a neighbour's

- **WHEN** an image that somebody pushed by hand, or that of `practice-owen`, should start as refunds in staging
- **THEN** it does not start

### Requirement: Production asks for the permit too

In production the permit SHALL name this app, this environment and this image, whatever Git or the platform says.

#### Scenario: Around the gate

- **WHEN** somebody got a new image of refunds into main of `deployments` without a yes
- **THEN** it does not start, the old version goes on, and Security is called

### Requirement: What others built starts as our copy

An image that we did not build, such as the database, SHALL start only with our statement that it is our copy and may run as it is (`as-is` in `specs/image-file`). A bare base starts nowhere. The signed package of `clusters/delivery` says which copies production takes, how each may start, and where our own tools may.

#### Scenario: Straight from the maker

- **WHEN** a cell names the maker's PostgreSQL instead of our copy
- **THEN** it does not start

### Requirement: Nothing slips in beside a program

The check SHALL see every container, also one added to a running program. It refuses files laid over a program or taken from another image, a setting that loads other code, a pass that opens the cluster itself (one for a called app is fine), a command beside the program, also as a health check, and a start command that is not the image's own: only the component's name may follow. The tool for a look inside (`pave/secrets-and-short-access`) SHALL need a permit that names person, app and end.

#### Scenario: A helper nobody agreed to

- **WHEN** somebody adds a container with a shell to a running copy of refunds
- **THEN** it does not start, and Amara or Daniel is called

### Requirement: A start needs nobody outside

The check SHALL read proofs from our own store. Which signers and keys count SHALL stand only in the signed package. It looks at no date but the end of a look inside. If it can't answer, nothing new starts, what runs goes on, and whoever is on call is called.

#### Scenario: GitHub is down

- **WHEN** GitHub is down, and a copy of refunds v1.1.0 dies three months after its release
- **THEN** a new copy starts

### Requirement: Tried every hour

Every hour a test inside production SHALL try to start an image without a permit, and to add a container to a running program. Kubernetes only says what it would do, so nothing ever starts by it. Each result arrives as a figure on the platform. If one would start, or a result is missing for two hours, Security is called.

#### Scenario: A mistake in the rules

- **WHEN** a new package leaves out the rule for permits
- **THEN** the program of the next test starts, and within the hour Security knows
