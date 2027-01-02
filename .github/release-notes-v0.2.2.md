A small release: the workbench can be moved to another computer or address, and its connections follow.

## New

- **[Moving to another computer or address](https://github.com/JSP-IT/ai-security-workbench/blob/v0.2.2/docs/moving.md)**: how to move a whole workbench with a backup, and how to bring a copy of its databases and volumes into an installation that has its own address, passwords and people.
- **Distributed AI Framework 0.3.1**: a computer that has been off for over 30 days tells how it joins again.

## Fixed

- After the address has changed, `./workbench.sh start` gives the workflows a new credential for RAG Quality Studio. Before, the connection stayed at the old address and `start` told of an error.

With AI Workflow Toolkit 0.4.0, Distributed AI Framework 0.3.1, RAG Quality Studio 0.3.0 and Security Audit Toolkit 0.3.1.

## Updating

Get the new version and run `./workbench.sh update`, which takes a backup first. See the [installation guide](https://github.com/JSP-IT/ai-security-workbench/blob/v0.2.2/docs/installation.md). Your workflows stay as they are.

For a new workbench, start with the [README](https://github.com/JSP-IT/ai-security-workbench#readme). You need Docker with Compose 2.24 or newer.
