# AI Security Workbench

[![CI](https://github.com/JSP-IT/ai-security-workbench/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/ai-security-workbench/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/ai-security-workbench)](https://github.com/JSP-IT/ai-security-workbench/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ed)
![Caddy 2](https://img.shields.io/badge/Caddy-2-1f88c0)
![Keycloak 26](https://img.shields.io/badge/Keycloak-26-4d4d4d)
![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169e1)
![Ollama](https://img.shields.io/badge/Ollama-local%20models-000000)

**AI Security Workbench** brings six open-source tools for careful AI and security work together as **one self-hosted whole**. One
command starts four of them on your own computer or server, connects them to each other and to a language model of your own, and gives
them one sign-in. The other two are desktop programs for the moment before a file goes anywhere. In English and in Finnish
(*Tekoäly- ja tietoturvatyöpöytä*), light and dark.

- **AI proposes, people decide.** The language model writes a draft, and the workflow stops until a person has read, corrected and
  approved it. The model has no rights of its own: it gets a text and gives a text.
- **Your data stays with you.** The model runs beside the applications. There is no telemetry, and nothing goes outside unless you
  connect it.
- **One command, ready connections.** The start makes the passwords and keys, gets the model and connects the applications. Each
  connection has a key of its own with only the rights that it needs.
- **Sign in once.** Keycloak signs people in to every application, and four groups give each person the right level everywhere.
- **The computers you already have.** They share the work of the language model. The owner of each decides what may be done on it.
- **Quality that is measured.** Test questions tell how often the AI finds the right guideline. A workflow repeats the measurement every
  week and asks a person when the result has got worse.
- **Try it at once.** An invented company shows the whole way from an assessment to a risk, also without downloading a model.
- **Take only what you need.** Every tool is also a product of its own that works alone, and all of them are open source.

> **Status: early version.** See the [changelog](CHANGELOG.md).

![The start page: the six applications with what each one does, and the state of the four that run on the workbench](docs/screenshots/start-page.png)

## Contents

- [What is in the workbench](#what-is-in-the-workbench)
- [What the applications do together](#what-the-applications-do-together)
- [The example: from a gap to a risk](#the-example-from-a-gap-to-a-risk)
- [Quick start](#quick-start)
- [Ways to use it](#ways-to-use-it)
- [People and levels](#people-and-levels)
- [Commands](#commands)
- [Security](#security)
- [Documentation](#documentation) · [Development](#development) · [License](#license)

## What is in the workbench

These four run on the workbench, each at an address of its own:

| Application | Address | What it does |
| --- | --- | --- |
| [AI&nbsp;Workflow&nbsp;Toolkit](https://github.com/JSP-IT/ai-workflow-toolkit) | <code>workflows.&#8288;&lt;domain&gt;</code> | Workflows that you draw in the browser. AI reads and writes, a person approves, and every step is on record. |
| [Distributed&nbsp;AI&nbsp;Framework](https://github.com/JSP-IT/distributed-ai-framework) | <code>cluster.&#8288;&lt;domain&gt;</code> | Your own computers share the work of a language model. If one disappears, the others finish. |
| [RAG&nbsp;Quality&nbsp;Studio](https://github.com/JSP-IT/rag-quality-studio) | <code>quality.&#8288;&lt;domain&gt;</code> | Measures whether an AI finds and cites the right documents, and shows which questions got worse. |
| [Security&nbsp;Audit&nbsp;Toolkit](https://github.com/JSP-IT/security-audit-toolkit) | <code>audit.&#8288;&lt;domain&gt;</code> | A company's own security assessments: 39 ready-made controls, evidence, risks, actions and reports. |

These two are installed on a person's own computer. They work without a network:

| Application | Runs on | What it does |
| --- | --- | --- |
| [Document&nbsp;Privacy&nbsp;Studio](https://github.com/JSP-IT/document-privacy-studio) | Windows, macOS, Linux | Shows what a Word, Excel, PowerPoint, OpenDocument text or PDF file reveals besides its text: names, comments, tracked changes, hidden sheets. |
| [Local&nbsp;Redact&nbsp;Studio](https://github.com/JSP-IT/local-redact-studio) | Windows, Linux | Covers the secrets in screenshots and logs for good, before you share them. |

Beside them run Caddy, PostgreSQL, Ollama and, for the shared sign-in, Keycloak. The workbench runs the published container images of the
applications unchanged.

## What the applications do together

Each one does its own work alone. Together the result of one is the beginning of the next:

| From | To | What you get |
| --- | --- | --- |
| Security&nbsp;Audit&nbsp;Toolkit | AI&nbsp;Workflow&nbsp;Toolkit | A completed assessment and a critical risk start their own workflows by themselves, with a signed message. |
| AI&nbsp;Workflow&nbsp;Toolkit | Distributed&nbsp;AI&nbsp;Framework | The computers of the cluster write the proposals as one job, with a model of your own. |
| AI&nbsp;Workflow&nbsp;Toolkit | Security&nbsp;Audit&nbsp;Toolkit | What a person has approved comes back as findings, ready to be made into risks. |
| RAG&nbsp;Quality&nbsp;Studio | AI&nbsp;Workflow&nbsp;Toolkit | The search that the workflow relies on is measured with test questions. |
| AI&nbsp;Workflow&nbsp;Toolkit | RAG&nbsp;Quality&nbsp;Studio | The measurement is repeated every week and compared with an approved one, and a person is asked when it got worse. |
| Document&nbsp;Privacy&nbsp;Studio, Local&nbsp;Redact&nbsp;Studio | You | You check or redact a file first, and then add it to a workflow or an assessment yourself. |

![How the six applications work together](docs/screenshots/connections.png)

The applications know each other only through their public interfaces, so you can make the same connections by hand between installations
of your own. [How it works](docs/how-it-works.md) has every step and what goes in it.

## The example: from a gap to a risk

An invented company has a yearly security assessment. Its worst finding is *Remote access lacks two-step sign-in*.

**1. The assessment is completed** in Security Audit Toolkit, which tells a workflow about it.

![The completed assessment in Security Audit Toolkit](docs/screenshots/assessment.png)

**2. The AI writes the proposals.** The workflow looks up the company's own guideline for each gap, and the language model writes what to
do and how to see that it is done.

**3. A person decides.** Each proposal can be corrected, and is approved or rejected by itself.

![A person reads the proposals of the language model in AI Workflow Toolkit, corrects them and approves or rejects them](docs/screenshots/approval.png)

**4. The approved ones come back as findings.** A person decides in Security Audit Toolkit which of them become risks.

![A finding that a person made into a risk](docs/screenshots/risk.png)

**5. A critical risk starts another workflow.** It proposes actions from the same guidelines, and a person decides on each. The risk itself
does not change.

**6. The search is measured.** RAG Quality Studio tells how often the workflow finds the right guideline.

<details>
<summary><b>More pictures</b>: the workflow, the job of the cluster, the findings and the measurement</summary>

![The workflow, at the step where a person decides](docs/screenshots/workflow-run.png)

![The same job in Distributed AI Framework: five texts, written by the computers of the cluster](docs/screenshots/cluster-job.png)

![The approved proposals as findings in Security Audit Toolkit](docs/screenshots/findings.png)

![The measurement in RAG Quality Studio: how often the search finds the right guideline](docs/screenshots/search-quality.png)

</details>

How serious a gap is comes from the assessment by a rule, not from the model. The proposals in the pictures are what the default model,
`gemma3:4b`, wrote without a graphics card, and nobody has corrected them. The same pictures in Finnish are in
[`docs/screenshots/fi/`](docs/screenshots/fi).

## Quick start

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose 2.24 or newer, and 12 GB of memory for the
language model. Without a model 4 GB is enough.

```bash
git clone https://github.com/JSP-IT/ai-security-workbench.git
cd ai-security-workbench
./workbench.sh start
```

Add `--mock` to try everything without downloading a model: the answers are then trial text. When the start is ready, open
<http://workbench.localhost:8540>. The start page tells how to sign in to the example, and only your own computer can open it.

## Ways to use it

| You want | Do this |
| --- | --- |
| To see how it works | `./workbench.sh start --mock` on your own computer |
| To use it by yourself | `./workbench.sh start` on your own computer, with a language model |
| To use it as a team | A server with [your own domain and automatic HTTPS](docs/installation.md#on-a-server-with-your-own-domain) |
| To use only some of the applications | [Choose them](docs/configuration.md#only-some-of-the-applications) at the start, and add others later |
| To use another model, or an Ollama that you already have | [Give its name or address](docs/configuration.md#the-model) |
| To give the model more power | [Join more computers](docs/configuration.md#more-computers-in-the-cluster) to the cluster |
| To use just one application | Its own installation guide, from the links [above](#what-is-in-the-workbench) |

## People and levels

With one sign-in the group of a person gives the level in every application:

| Group | May |
| --- | --- |
| Readers | Read everything, change nothing |
| Auditors | Also read the logs, the people and the settings, and make assessments |
| Users | Do the daily work: decide on proposals, run measurements, answer assessments |
| Administrators | Also keep the people, the connections and the settings |

The applications can also keep their own sign-ins. [People and levels](docs/people.md) has both ways.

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

## Security

- By default only your own computer can open the workbench. The databases are in a network without a way out.
- Each application has its own database, its own user and its own keys, which last for a year and are renewed by `start`.
- The desktop programs never use the network, and they are not connected to the workbench on purpose.
- An AI can be wrong. That is why nothing that it writes goes on without a person.

Report a security problem privately, as [SECURITY.md](SECURITY.md) tells.

## Documentation

- [Installation](docs/installation.md): your own computer, a server with your own domain and HTTPS, updating, backups
- [Moving](docs/moving.md): to another computer, or the contents into an installation with another address
- [Settings](docs/configuration.md): only some of the applications, another model, more computers in the cluster
- [How it works](docs/how-it-works.md): the connections, the example, and what goes from where to where
- [People and levels](docs/people.md): one sign-in, and who may do what

## Development

[CONTRIBUTING.md](CONTRIBUTING.md) tells how to run the tests. `scripts/journeys.sh` walks through a running workbench in a real browser,
from application to application, and tells what does not work. It needs Node.js, and `scripts/journeys.sh --help` lists the journeys.

## License

[MIT](LICENSE). The applications have their own licences: Distributed AI Framework is under Apache 2.0 and the other five under MIT.
