# Security policy

Please report a vulnerability privately with
[GitHub's private vulnerability reporting](https://github.com/JSP-IT/ai-security-workbench/security/advisories/new), not
in a public issue. A vulnerability in one application belongs to its own repository, but a report here also finds its way.

Security fixes go to the latest release.

## How the workbench protects your data

- **Only your own computer** reaches it by default: every port listens to 127.0.0.1. Opening it needs your own domain, and then
  everything goes through HTTPS.
- **Generated secrets.** The first start makes every password and key, different in each installation, into the file `.env` that only
  its owner can read. There are no default passwords, also not in the example.
- **Apart from each other.** Each application has its own database user, which cannot open the other databases. The databases
  are in a network without a way out. Keys between the applications have only the rights that their work needs, and end after a year.
- **Public interfaces only.** The setup signs in as the administrator in the same way as a person. Secrets that it carries from one
  application to another are not written to files or logs.
- **Containers** have a read-only file system and no extra rights, cannot get new ones, and have a limit of memory. No container
  gets the socket of Docker.
- **One sign-in** uses OpenID Connect with a client secret and PKCE. Each application checks the rights itself. Too many wrong
  passwords stop the sign-in for a while. On a server only the realm of the workbench can be reached, not the pages of the
  administrator of Keycloak itself.
- **AI proposes, a person decides.** The model gets texts and gives a text. What goes back to the audit application waits for the
  approval of a person, and the workflow engine enforces it.
- **The start page** is only files. It has a strict Content Security Policy, gets nothing from outside, and answers only to its own
  name. On your own computer it shows the generated sign-ins of the invented example people, never that of the administrator.
- **No telemetry.** The workbench sends nothing to us or to anybody else. It downloads container images and models.
- **This repository:** gitleaks scans the full history, `npm audit` checks the tools of the tests, the workflow actions are pinned to a
  commit, and Dependabot follows the images, the actions and the tools.

## Known limits

- `.env` and the backups open everything. Whoever can use Docker on the computer can read them all.
- `.env` also has the present password of an administrator, which the workbench needs for renewing the keys between the applications.
- With separate sign-ins, closing an account has to be done in every application.
- Containers in the same network can reach each other. Ollama has no sign-in, so any of them can use the model.
- Keycloak has a writable file system in its container, because it builds itself at the start.
- The images are pinned to a version, not to a checksum.
- The example is for trying. Use `--no-example` for real work.
