# Spec Delta

## Purpose

The lock in front of every start, inside the cluster. It asks whether we built this, and in production whether somebody said yes to it here. The proofs stand in `company-specs/evidence`.

## ADDED Requirements

### Requirement: Only what we built starts

In every cluster, whenever a program starts or its image changes, the image SHALL carry our build record: made from main of the app's own repository, by a version of the shared build that stands in `security-guardrails/build-versions.yaml`. Anything else is refused, with rule SEC-01 and the reason. An image from a pull request starts only in its preview (`platform-workflows/previews`), one in `security-guardrails/blocked.yaml` nowhere, and a copy as said below.

#### Scenario: Pushed by hand, or a neighbour's

- **WHEN** an image that somebody pushed by hand, or that of `practice-owen`, should start as refunds in staging
- **THEN** it does not start

#### Scenario: Another branch, another owner, another build

- **WHEN** an image of payments was made from another branch, in a copy of the repository under another account, or by a changed copy of the shared build
- **THEN** it does not start

#### Scenario: A preview has its own place

- **WHEN** an image from pull request 41 of refunds should start in the preview of pull request 42, or in staging
- **THEN** it does not start. In its own preview it does

### Requirement: An app is known by its repository

The app of an image SHALL be the one whose repository made it: payments for `product-api-payments` (`company-specs/app-file`, "An app has one name, and its repository is called after it"). A name that no app can have SHALL count for nobody. Three programs read such a name here: the shared words, this rule, which has the form written down a second time, and the filler. `test/names.ts` holds some eighty names with the right answer, and all three SHALL give it.

#### Scenario: The repository has the longer name

- **WHEN** the repository of payments is called `product-api-payments` from now on, and makes a new version
- **THEN** it starts as payments, and nowhere else

#### Scenario: A name that only looks like one

- **WHEN** an image was made in `product-foo-payments`, in `Product-api-payments` or in `product-api-product-web-payments`
- **THEN** it does not start as payments, nor as any other app

#### Scenario: One list of names, and three answers

- **WHEN** somebody changes the form of such a name in one of the three, and `product-api-` with 21 letters behind it is an app there
- **THEN** the test for the list is red, and names it

### Requirement: The six apps from before keep their place

Six apps ran here before that, from repositories that had only the name of the app. Their images from then SHALL go on starting, and nobody else's with such a name. For these six the number that GitHub gave to the repository SHALL fit too, whatever the repository is called: somebody else can take a name again, and nobody a number.

#### Scenario: An image from before

- **WHEN** a copy of payments dies, and its image was made while the repository was still called `payments`
- **THEN** a new copy starts

#### Scenario: Somebody takes the old name

- **WHEN** the repository of payments has its longer name, and somebody makes a new repository `payments` or `product-web-payments` and builds an image there
- **THEN** it starts nowhere

### Requirement: Production asks for the permit too

In production the permit SHALL name this app, this environment and this image, whatever Git or the platform says.

#### Scenario: Around the gate

- **WHEN** somebody got a new image of refunds into main of `platform-deployments` without a yes
- **THEN** it does not start, the old version goes on, and Security is called

### Requirement: What others built starts as our copy

An image that we did not build, such as the database, SHALL start only with our statement that it is our copy and may run as it is (`as-is` in `company-specs/image-file`). A bare base starts nowhere. The signed package of `platform-clusters/delivery` says which copies production takes, how each may start, and where our own tools may.

#### Scenario: Straight from the maker

- **WHEN** a cell names the maker's PostgreSQL instead of our copy
- **THEN** it does not start

### Requirement: Nothing slips in beside a program

The check SHALL see every container, also one added to a running program. It refuses files laid over a program or taken from another image, a setting that loads other code, a pass that opens the cluster itself (one for a called app is fine), a command beside the program, also as a health check, and a start command that is not the image's own: only the component's name may follow. The tool for a look (`platform-cli/secrets-and-short-access`) SHALL need a permit that names person, app and end.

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

### Requirement: The rules of before come back at once

One command SHALL bring back the rules that stood in a cluster before the last change, while the check stays on. It SHALL need nothing from outside, and nothing that has to start for it. When the check itself is dead, nobody can change its rules, so another command SHALL open the cluster on purpose.

#### Scenario: A new rule refuses everything

- **WHEN** new rules refuse every app in production, and GitHub is down
- **THEN** Mateo types one command, the rules of before stand there again, and the apps start by themselves

#### Scenario: The last check itself is dead

- **WHEN** no copy of the last check runs any more in production, and none can be brought to life
- **THEN** Mateo opens production with one command, everything starts again, and Mateo closes it when the check lives
