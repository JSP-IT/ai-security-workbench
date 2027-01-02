# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.2] - 2027-01-02

### Added

- [Moving to another computer or address](docs/moving.md): how to move a whole workbench with a backup, and how to bring a copy of the
  databases and volumes into an installation that has its own address, passwords and people.

### Changed

- Distributed AI Framework 0.3.1: a computer that has been off for over 30 days tells how it joins again.

### Fixed

- After the address has changed, `./workbench.sh start` gives the workflows a new credential for RAG Quality Studio. Before, the
  connection stayed at the old address and `start` told of an error.

## [0.2.1] - 2027-01-01

### Added

- [Files for other applications](docs/how-it-works.md#files-for-other-applications): a draft of a quotation, the draft minutes of a
  meeting and the corrective actions of an assessment can be saved for the applications of Business Suite. They are optional, and
  nothing is connected to them.

### Changed

- AI Workflow Toolkit 0.4.0 and Security Audit Toolkit 0.3.1.

## [0.2.0] - 2027-01-01

### Added

- The start page shows what needs attention, such as critical risks, approvals, late corrections and failed messages, and a few
  numbers of each application. The browser asks the applications with the person's own sign-in, so everybody sees only what
  they may see there. Nothing is copied or stored.
- An administrator sees there when a key ends soon and when the latest backup is old.
- A workflow for critical risks: it proposes actions from the guideline, a person decides on each, and the approved ones come back as
  one finding. The risk itself does not change.
- `./workbench.sh start --new-workflows` takes the new workflows into use in an installation from an earlier version. Without
  it, nothing that you have is changed.
- `./workbench.sh check-backup` tells whether a backup can be used, without touching the workbench.

### Changed

- A person approves or rejects each proposal of an assessment by itself. The code and the severity always stay with the gap
  that the proposal was made for.
- The weekly workflow compares the search with a measurement that has been approved as the baseline, and not with the previous one.
- AI Workflow Toolkit 0.3.0, Distributed AI Framework 0.3.0, RAG Quality Studio 0.3.0 and Security Audit Toolkit 0.3.0.

### Fixed

- The README tells the licences right: Distributed AI Framework is under Apache 2.0 and not MIT.

## [0.1.1] - 2026-12-27

### Added

- Pictures of the workbench and its example in English and Finnish, and `scripts/screenshots.mjs`, which takes them.
- The README tells what the applications do together, shows the example step by step, and has the ways to use the workbench.

### Changed

- RAG Quality Studio 0.2.1 and Security Audit Toolkit 0.2.1.

### Fixed

- The shared sign-in reads the address of the form of Keycloak right also when it contains an escaped `&`.

## [0.1.0] - 2026-12-27

The first version, with AI Workflow Toolkit 0.2.0, Distributed AI Framework 0.2.0, RAG Quality Studio 0.2.0 and Security Audit Toolkit
0.2.0.

### Added

- One command, `./workbench.sh start`, that starts the four applications, one PostgreSQL, a proxy and Ollama, and connects them through
  their public interfaces. Passwords and keys are generated at the first start.
- One sign-in with Keycloak: four groups that give the level in every application. Without it, each application has its own.
- A start page in English and in Finnish with six applications, their state, a drawing of the connections and the example. The
  choice of language and appearance holds in every application.
- An example from a completed assessment to proposals that a person corrects and approves, and back, a measurement of the search that
  the workflow uses, and a workflow that repeats the measurement every week and asks a person when the search has got worse.
- A server with your own domain and automatic HTTPS.
- Any selection of the applications, an Ollama of your own, more computers in the cluster, and a mock model.
- Backup, restore, update and removing.
- `scripts/journeys.sh`, which walks through the applications in a browser the way people use them and tells what does not work.
