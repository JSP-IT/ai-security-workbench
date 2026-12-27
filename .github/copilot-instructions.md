# Instructions for developers and AI agents

AI Security Workbench starts four released applications together with Docker Compose and connects them: AI Workflow Toolkit, Distributed
AI Framework, RAG Quality Studio and Security Audit Toolkit. Document Privacy Studio and Local Redact Studio are desktop programs that
belong to the same collection. This repository has no application code: a Bash script, Compose and Caddy files, a setup program in plain
JavaScript without dependencies, and a start page of static files.

## Check and test

```bash
npm ci
npm run lint
npm test                                  # no Docker
scripts/check.sh                          # Compose and Caddy files
./workbench.sh start --mock               # then the rest
npm run test:example
PLAYWRIGHT_CHANNEL=chrome npm run test:page
scripts/journeys.sh --write               # people's tasks through the applications
npm run test:keycloak                     # with the shared sign-in
npm run test:operations
./workbench.sh remove --yes
```

## Lasting rules

- **Connections only through the public interfaces** of the applications. Never write to their databases, read codes from their logs or
  patch their images. A need goes to the repository of the application.
- **Every application works alone.** A missing or stopped application never stops the others: its card tells it, and the setup skips
  what needs it.
- **The setup is safe to run again.** It remembers ids in its state and looks up by name before it makes anything.
- **Secrets** are generated, stay in `.env`, and are never printed except by `./workbench.sh sign-in`. The start page shows only the example
  people, and only on the own computer.
- **Ports listen to 127.0.0.1** unless the user has given a domain or opened the port of the agents.
- **AI proposes, people decide.** The severity comes from a rule. Nothing goes to the audit application without an approval, and
  what comes back starts nothing.
- **Versions** of images are only in `compose.yaml`.
- **The start page**: six equal cards, no outside requests, no inline scripts or styles, English and Finnish, axe clean in both
  appearances and on a phone. It is the only one that makes the cookie `workbench_preferences`.
- **The mock** is always told to be a mock.
- `workbench.sh` works in Bash 3.2 (macOS) and passes ShellCheck.

## In the same change

- Tests, both languages, the documents in [docs/](../docs), and a line under *Unreleased* in [CHANGELOG.md](../CHANGELOG.md).
- Commit messages are plain English sentences, with no `Co-authored-by` or AI attribution lines.
