# Spec Delta

## Purpose

How programs reach each other, our staff and the world outside: not at all, until a line in an app file opens one way.

## ADDED Requirements

### Requirement: Closed at first

A component SHALL reach nobody, not even the database of its own app, and be reached by nobody, until a line in an app file says so.

#### Scenario: A component without a line

- **WHEN** Owen adds `mailer` to refunds and writes nothing but its type
- **THEN** it reaches neither payments, nor the database of refunds, nor the internet

### Requirement: Both files have to agree

A way between two apps SHALL be open only while the caller names the other app under `calls`, and that app names the caller under `openTo`. It is open for the component with that line only.

#### Scenario: The neighbour of the sender

- **WHEN** ledger is open to refunds, where only `sender` names it, and `api` of refunds calls it
- **THEN** the call is blocked, and the same call from `sender` goes through

### Requirement: Three gateways and no other way

Calls from the internet SHALL come in through the public gateway only, to apps open to `public` or `agents`, or as the signed reply of a partner. Our own staff SHALL come in through the private one, after our sign-in. Every call to the outside SHALL leave through the third, from a component that names the partner, to an address for this environment from the signed package (`platform-clusters/delivery`).

#### Scenario: A stranger looks for refunds

- **WHEN** a stranger calls refunds at the public gateway
- **THEN** nothing answers, while a signed reply of the card processor still comes in

### Requirement: A flood stops at the gateway

The public gateway SHALL refuse more than a set number of calls a minute from one caller.

#### Scenario: Too many at once

- **WHEN** a test calls merchant-app a hundred times more often than one caller may
- **THEN** the gateway turns most of them away, and other callers notice nothing

### Requirement: A name is looked up only if it is opened

A program SHALL get an answer only for the names that its app file opens, because a name can carry a message.

#### Scenario: A stolen package calls home

- **WHEN** a hacked package in payouts looks up a name that starts with an account number
- **THEN** it gets no answer, and no server outside sees the name

### Requirement: Encrypted, and the caller proves who it is

Calls between cells SHALL be encrypted on their way between machines. The caller SHALL be known by a proof from the cluster, never by its address or what it says about itself. A pass from the cluster tells the called app who calls, so it can check each action itself (`platform-golden-paths/starter-code`). The called app shows no proof of its own: the network alone knows which program stands behind a name, and only the cluster can change that.

#### Scenario: Somebody says they are refunds

- **WHEN** a program in merchant-app calls ledger and says that it is refunds
- **THEN** the call is blocked

### Requirement: Calls are counted, shared out and never repeated

The network SHALL count calls, failures and time for each component, caller and version, also when the app hangs. It SHALL share calls between two versions as `platform-pave/releases` asks, for callers inside and outside the cluster. It MUST NOT send a failed call a second time.

#### Scenario: The first ten per cent

- **WHEN** refunds v1.1.0 is at its first step, and merchant-app calls refunds 1,000 times
- **THEN** about 100 calls reach v1.1.0
