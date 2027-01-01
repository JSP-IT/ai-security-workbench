# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The start page shows what needs attention, such as critical risks, approvals, late corrections and failed messages, and a few
  numbers of each application. The browser asks the applications with the person's own sign-in, so everybody sees only what
  they may see there. Nothing is copied or stored.
- An administrator sees there when a key ends soon and when the latest backup is old.
- `./workbench.sh check-backup` tells whether a backup can be used, without touching the workbench.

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
