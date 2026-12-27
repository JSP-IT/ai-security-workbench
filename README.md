# AI Security Workbench

[![CI](https://github.com/JSP-IT/ai-security-workbench/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/ai-security-workbench/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/ai-security-workbench)](https://github.com/JSP-IT/ai-security-workbench/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ed)
![Caddy 2](https://img.shields.io/badge/Caddy-2-1f88c0)
![Keycloak 26](https://img.shields.io/badge/Keycloak-26-4d4d4d)
![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169e1)
![Ollama](https://img.shields.io/badge/Ollama-local%20models-000000)

Six tools for careful AI and security work, as one whole. One command starts four of them on your own computer or server,
connects them to each other and to a language model of your own, and gives them one sign-in. The other two are desktop
programs for the moment before a file goes anywhere. In English and in Finnish (*Tekoäly- ja tietoturvatyöpöytä*).

| Application | What it does | Where |
| --- | --- | --- |
| [AI Workflow Toolkit](https://github.com/JSP-IT/ai-workflow-toolkit) | Workflows where AI makes the first draft and a person decides | Workbench |
| [Distributed AI Framework](https://github.com/JSP-IT/distributed-ai-framework) | Your own computers share the work of a language model | Workbench |
| [RAG Quality Studio](https://github.com/JSP-IT/rag-quality-studio) | Measures how well an AI finds the right documents | Workbench |
| [Security Audit Toolkit](https://github.com/JSP-IT/security-audit-toolkit) | Security assessments with evidence, risks and corrections | Workbench |
| [Document Privacy Studio](https://github.com/JSP-IT/document-privacy-studio) | Shows what a Word, Excel, PowerPoint or OpenDocument text file reveals besides its text | Your computer: Windows, macOS, Linux |
| [Local Redact Studio](https://github.com/JSP-IT/local-redact-studio) | Covers the secrets in a PNG or JPEG picture or a text file | Your computer: Windows, Linux |

Each of them also works alone, without the others and without this repository. The link of each leads to its own installation
guide.

## Try it

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose 2.24 or newer, and 12 GB of memory for the
language model. Without a model 4 GB is enough.

```bash
git clone https://github.com/JSP-IT/ai-security-workbench.git
cd ai-security-workbench
./workbench.sh start
```

Add `--mock` to try everything without downloading a model: the answers are then trial text. When the start is ready, open
<http://workbench.localhost:8540>. The start page tells how to sign in to the example.

Only your own computer can open the workbench. Nothing leaves it: there is no telemetry, and the model runs beside the
applications.

## The example

An invented company has a yearly security assessment. Its worst finding is *Remote access lacks two-step sign-in*.

1. The assessment is completed in Security Audit Toolkit. The application tells a workflow about it in a signed message.
2. The workflow goes through the gaps. It looks up the guideline of the company for each, and the language model writes a
   proposal. The whole list is one job of the cluster.
3. A person reads the proposals, corrects them and approves or rejects them.
4. The approved ones go back to Security Audit Toolkit as findings. A person decides there which of them become risks.
5. RAG Quality Studio measures how often the search of the workflow finds the right guideline.

AI proposes, and people decide. How serious a gap is comes from the assessment by a rule, not from the model. More in
[How it works](docs/how-it-works.md).

## Use it

- [Installation](docs/installation.md): your own computer, a server with your own domain and HTTPS, updating, backups
- [Settings](docs/configuration.md): only some of the applications, another model, more computers in the cluster
- [How it works](docs/how-it-works.md): the connections, the example, and what goes from where to where
- [People and levels](docs/people.md): one sign-in, and who may do what

## Commands

```text
./workbench.sh start      starts and connects; safe to run again
./workbench.sh sign-in    shows the address and the generated sign-ins
./workbench.sh status     tells which parts are running
./workbench.sh stop       stops; the data stays
./workbench.sh backup     saves everything to the folder backups
./workbench.sh update     makes a backup and gets the applications of this version
./workbench.sh remove     removes the data and the settings, after a question
```

`scripts/journeys.sh` walks through a running workbench in a real browser, from application to application, and tells what does not
work. It needs Node.js. `scripts/journeys.sh --help` lists the journeys.

## Taking part

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as [SECURITY.md](SECURITY.md) tells.

[MIT](LICENSE)
