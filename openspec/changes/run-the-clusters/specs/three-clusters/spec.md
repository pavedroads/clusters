# Spec Delta

## Purpose

Three Kubernetes clusters, split by how much we trust them: what each holds, what it can reach, and what goes on without it.

## ADDED Requirements

### Requirement: Split by trust

The platform cluster SHALL hold Pave with the key service of its App, the sign-in, OpenRiti, the lines and figures of all apps and the door to the agents' models, and be guarded like production. Non-production SHALL hold development, previews, staging and the agents' workspaces, with test data only. Production SHALL hold only production. Each environment has its own secret store, and a cell for each app with a limit for all that it takes.

#### Scenario: Staging asks for a password of production

- **WHEN** refunds in staging asks for the production value of `CARD_PROCESSOR_KEY`
- **THEN** it gets nothing

### Requirement: The link goes out, and can do little

The links of non-production and production SHALL be opened from inside, so nobody outside reaches their Kubernetes. Over it the platform can make, change and end cells, and hand in a secret value sealed for this cluster. It MUST NOT read a secret or a line of a log, change a part of the cluster, give itself a right, or delete a database or files in production. In non-production it can delete them, because a test copy goes with its pull request.

#### Scenario: Somebody holds the platform cluster

- **WHEN** somebody who controls the platform cluster asks production for the secrets of payouts
- **THEN** production refuses, while a normal release still goes through

### Requirement: Apps go on without the platform

While GitHub, Pave, the platform cluster or non-production is down, every app in production SHALL go on, also when a copy starts again. Only changes wait. Once a year each part SHALL be broken on purpose, to see if its page is right.

#### Scenario: The platform cluster is gone at noon

- **WHEN** the platform cluster is down, and a copy of payments dies
- **THEN** a new copy starts, and no café notices

### Requirement: Images come from our own store

Every image that starts in a cluster SHALL come from our own store beside them, never from its maker: what others built as our signed copy (`platform-images/copies`), what we built with its proofs. All images of an app SHALL lie there under its one name, whatever its repository is called, now or before. The store SHALL take additions only: no account can change or delete one.

#### Scenario: The line is cut

- **WHEN** Mateo makes non-production again from nothing, without the internet
- **THEN** every part of it starts from our store

#### Scenario: The repository gets another name

- **WHEN** the repository of payments is called `product-api-payments` from now on
- **THEN** its new images lie beside the old ones as `pavedroads/payments`, and no cell needs another address

#### Scenario: Two repositories for one app

- **WHEN** `company-org` names `product-api-loyalty` and `product-web-loyalty`
- **THEN** our store brings nothing new for loyalty until one of them is left, and every other app goes on

### Requirement: A cluster is made again from Git

One command SHALL make each cluster again from Git, our store and the copies of its data. Critical apps, Pave and staging SHALL be back within 4 hours, with at most 5 minutes of data lost.

#### Scenario: Production is lost

- **WHEN** production is thrown away in a drill, and Mateo makes it again
- **THEN** the critical apps answer within 4 hours, in the versions that Git names

### Requirement: Copies stand outside, and are tried

Copies of data SHALL stand outside the cluster they come from. It can add one, never change or delete one. Production deletes data by itself when its time is over (`platform-archetypes/resource-types`), and the store deletes the copies. Only two people together SHALL read one. Once a month each is brought back into an empty place beside the original, never in non-production: those of the apps, Pave, the sign-in, our boards and repositories (`company-org/boards`).

#### Scenario: A break-in reaches for the copies

- **WHEN** somebody who controls the production cluster tries to delete the copies of payouts
- **THEN** the store refuses
