# Spec Delta

## Purpose

Lines, figures and traces of every app: there without setting them up, without personal data, and only for those who may look.

## ADDED Requirements

### Requirement: There from the first start

Lines, processor, memory and what the cost is counted from SHALL be there from the first start of a component. Calls, failures, speed and traces SHALL be there from its first call. A team sets nothing up. Each line says from which app, component, version and environment it comes.

#### Scenario: Owen's first component

- **WHEN** `mailer` starts in development for the first time
- **THEN** within a minute Owen reads its lines on the page of refunds

### Requirement: Who did what is a line too

Who did what in Kubernetes, the stores of keys and secrets, the sign-in and GitHub, and each sign-in through SSH, SHALL be a line, kept for a year. The sign-in of a strong account SHALL raise the alarm for the other person (`org/strong-accounts`).

#### Scenario: Tom mends the machine at night

- **WHEN** Tom signs in to the machine of the clusters through SSH at 02:00
- **THEN** that line calls Amara before 02:05

### Requirement: Personal data goes first

A list SHALL name the fields that may stay in lines, traces and figures. Everything else SHALL be dropped before it leaves the cluster. A new name on the list needs a yes from Security.

#### Scenario: A name in a line

- **WHEN** payouts prints a line with the fields `customer` and `account`, which are not on the list
- **THEN** Ravi reads that two fields are hidden, and nobody finds them in the store

### Requirement: The same answer at every door

Who may read SHALL follow from `data` in the app file. `confidential`: its own team, and whoever is on call. `internal`: all of us, but no guest. `public`: anybody. The command, the portal and an agent get the same answer, and an agent gets no more than the person who asked it. What somebody reads of an app that is not their team's is written down.

#### Scenario: Chloe's week on call

- **WHEN** Chloe of Settlement reads the lines of refunds, an app of Checkout, in the week on call
- **THEN** they see them, and Checkout sees that they looked
- **AND** a week later the same question is refused

### Requirement: Kept for a while, then gone

Other lines and traces SHALL be deleted after 30 days, in the small demo after 3, and figures after 45. What has to be known for longer stands in the run record.

#### Scenario: The auditor asks for September

- **WHEN** in December the auditor asks for the lines of the release R-1077 in September
- **THEN** the lines are gone, and `specs/run-record` still says who, what and when

### Requirement: A blocked call explains itself

Each call and lookup that `clusters/app-network` blocks SHALL stand among the lines of the app that made it, with both names and the reason. Many of them from one app SHALL raise an alarm for its team and Security.

#### Scenario: Payouts and payments

- **WHEN** `api` of payouts calls payments, which is not open to payouts
- **THEN** `pave app logs payouts` shows "api called payments: blocked", and that payments is not open to payouts

### Requirement: An app never waits for its signals

If signals can't be sent, the app SHALL go on, and its cluster SHALL keep them for at least two hours and send them later. A hole SHALL be shown as a hole, never as zero.

#### Scenario: An hour without the platform cluster

- **WHEN** it comes back
- **THEN** the lines of that hour arrive
