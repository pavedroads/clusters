# Spec Delta

## Purpose

When somebody is called, which person, and what they read.

## ADDED Requirements

### Requirement: One alarm for each component

Each component SHALL have one alarm, measured outside the app. An `api` or `custom` fails too often, is too slow, or has no copy ready. A `web` too, or it does not open from two places outside (the demo has one). The oldest message of a `worker` waits longer than its goal. A `job` had no good end by its time.

#### Scenario: A job that never started

- **WHEN** `payout-file` has 45 minutes from 02:30, and never starts
- **THEN** a person is called at 03:15

### Requirement: The speed of failing decides

A person SHALL be called when at least ten calls went wrong, 14.4 times faster than the goal allows, over one hour and over five minutes, or 6 times faster, over six hours and over 30 minutes. The goal comes from the app file or its tier. Critical apps SHALL call day and night, standard ones in working hours. Low ones wait on the morning list, development and staging call nobody.

#### Scenario: Four in a hundred

- **WHEN** refunds promises 99.9%, and since 02:36 four in 100 calls fail
- **THEN** Chloe is called at 02:58

### Requirement: An alarm is an issue

An alarm SHALL open one issue, labelled `alarm`, in the repository of its app, or in `platform-clusters` for a part of the platform. It names whoever is on call, what fails, since when, the last release and the runbook, never a customer, an amount or a log line. The same trouble opens no second one. Pave adds its number, such as INC-209, within a minute, or when it is back. One setting plugs in a phone service.

#### Scenario: The card processor is down

- **WHEN** payments and refunds both fail because of the card processor
- **THEN** one issue names all three, and one person is called

### Requirement: An alarm ends by itself

The issue SHALL close five minutes after the trouble is over, and say how long it took. When the trouble comes back within a day, the same issue SHALL open again, and wait twice as long before it closes, up to an hour. While the figures of a cluster are missing, no alarm about it SHALL end. Whoever closes an issue too early finds it open again.

#### Scenario: A program that starts and falls over all night

- **WHEN** the letterbox stops six times between 01:00 and 04:00
- **THEN** one issue tells the whole night, and five others were never opened

### Requirement: Strangers read issues, and can write them

An alarm for Security, or for one person such as the other holder of a strong account (`company-org/strong-accounts`), SHALL name them, and say in public only that the rest stands in the portal (`platform-cli/portal-pages`). Our programs SHALL believe only alarms that our Apps opened.

#### Scenario: Tom opens the approval machine at 02:00

- **WHEN** a stranger reads the issue for Amara
- **THEN** they learn neither the account nor the door

### Requirement: One rota for all apps

An alarm SHALL call whoever `company-org/rota.yaml` names for this week, and skip who is `away`, or invented and played by nobody. Only their answer counts: without it the issue names the second call after ten minutes, then the owners. Whoever is on call may wake one approver for an urgent fix, but SHALL change no customer's data by hand.

#### Scenario: Yuki does not wake up

- **WHEN** Yuki has not answered for ten minutes, and a stranger wrote "I am on it"
- **THEN** the issue names Amara and Daniel too

### Requirement: Every alarm leaves from outside

All alarms SHALL leave through the check on the approval machine, so they work while Pave or a cluster is down. Every minute it asks the platform cluster which alarms ring and whether figures from each cluster arrive, and opens our pages. No answer SHALL be an alarm too.

#### Scenario: Silence

- **WHEN** no figure from production has arrived for five minutes
- **THEN** a person is called
