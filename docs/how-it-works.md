# How it works

```mermaid
flowchart LR
  person([You check a file first]) -.-> audit & workflows
  subgraph workbench [Workbench]
    audit[Security Audit Toolkit] -- completed assessment --> workflows[AI Workflow Toolkit]
    workflows -- approved findings --> audit
    workflows -- AI work --> cluster[Distributed AI Framework]
    cluster --> model[(Ollama)]
    quality[RAG Quality Studio] -- test questions --> workflows
    workflows -- weekly measurement --> quality
  end
```

The applications know each other only through their public interfaces: signed webhooks, import tokens and API keys. Nothing
writes to the database of another. That is why each of them also works alone, and why you can make the same connections by
hand between installations of your own.

## What the setup does

`./workbench.sh start` starts the containers and then runs a small program once ([setup/setup.mjs](../setup/setup.mjs)). It signs in as the
administrator in the same way as a person, and

1. accepts this computer as the first agent of the cluster,
2. gives AI Workflow Toolkit a token of the cluster, and makes the cluster its default AI connection,
3. makes the organisation in Security Audit Toolkit, and gives AI Workflow Toolkit an import token,
4. makes the knowledge collection and the workflow, with a webhook as its trigger,
5. gives the address and the secret of the webhook to Security Audit Toolkit,
6. gives RAG Quality Studio an API key of AI Workflow Toolkit, for measuring the search,
7. gives AI Workflow Toolkit a token of RAG Quality Studio, for starting measurements,
8. makes the example, if you chose it.

It remembers what it has done, so it does nothing twice and does not touch what you have changed. A secret goes straight from the
application that made it to the one that uses it, and is not written to a file or a log.

### The keys last for a year

No application has the password or the key of an administrator of another. Each connection has its own key or token with only the
rights that it needs, and it works for 365 days. `./workbench.sh start` makes a new one when half of the time is left, puts it in the
connection and removes the old one. So **run `./workbench.sh start` at least twice a year**, also on a server that never stops:
the applications keep running while it does this. It needs the
[present password of the administrator](people.md#the-password-of-the-administrator). If a
key has already ended, the same command repairs the connection.

## The way of an assessment

| Step | From | To | What goes |
| --- | --- | --- | --- |
| 1 | Security Audit Toolkit | AI Workflow Toolkit | A webhook with an HMAC signature and the report, without names of people or evidence |
| 2 | AI Workflow Toolkit | Distributed AI Framework | The question of the search, and one job with a text for each gap |
| 3 | A person | AI Workflow Toolkit | The decision, and the proposals as the person corrected them |
| 4 | AI Workflow Toolkit | Security Audit Toolkit | The approved findings as a file, with an import token |

- **The severity** comes from the assessment by a rule: a requirement that is not met is high when its weight is 3 and medium
  otherwise, and one that is met in part is one step lower. The model only writes a text.
- **The person has the last word.** The proposals are one text, where each begins with a `##` heading. The person can correct it, take a
  whole part away or add one of their own. What is left goes on, and a part that the assessment does not know is medium.
- **Nothing goes round.** The webhook tells only about completed assessments. An import completes nothing, so what comes back
  starts no workflow. A test checks this.
- **The model has no rights.** It gets texts and gives a text. It cannot send, approve or change anything.
- **The same report twice** makes one import, because the receiver knows its checksum.

## The weekly measurement

In the example, the workflow *Weekly check of search quality* runs every Monday at six. RAG Quality Studio asks the search its test
questions and compares the answers with the previous measurement. When nothing has got worse, the workflow only tells the result.
When something has, a person decides whether the list goes to Security Audit Toolkit. The severity is written in the workflow:
medium, until you change it.

It comes from a ready example in AI Workflow Toolkit. For your own knowledge, make a dataset of your own questions in RAG Quality
Studio, and use the same example with it. The connections are ready also without the example company.

## The two desktop programs

Document Privacy Studio and Local Redact Studio are not connected to the workbench, on purpose: they never use the network. Use
them before you give a file to a workflow, or add a picture or a log to an assessment as evidence. You move the file yourself.

- Document Privacy Studio reads DOCX, XLSX, PPTX and ODT files, and only tells what it finds. It does not read PDF files.
- Local Redact Studio covers areas of PNG and JPEG pictures and parts of plain text files, and saves a copy.

Their guides tell what to use for what, and what neither of them does:
[documents](https://github.com/JSP-IT/document-privacy-studio/blob/main/docs/safe-sharing.md),
[pictures and logs](https://github.com/JSP-IT/local-redact-studio/blob/main/docs/safe-sharing.md).

## The network

Everything goes through Caddy. By default it listens only to your own computer, at the port 8540. The databases are in a
network without a way out. Each application has its own database, its own user and its own keys.

| Address | |
| --- | --- |
| `workbench.localhost:8540` | The start page: files only, without a server program |
| `workflows.`, `cluster.`, `quality.`, `audit.` | The applications |
| `auth.` | Keycloak: the sign-in page |
| port 8541 | Agents of other computers, with certificates on both sides |

The start page asks Caddy whether the applications answer. It gets nothing from outside.

### The figures of the start page

The page has no server and no database of its own. The browser asks each application for its summary, `GET /api/v1/summary`, with
the session that the person has there. The answer has numbers and addresses, and for administrators the names and the last days of
keys, but no titles, no names of people and no secrets. An application lets only the address of the start page read it, and only
this one path (`SUMMARY_ORIGIN`). Asking changes nothing and does not keep anybody signed in.

So everybody sees only what the application itself would show them, and nothing of an application where they are not signed in.
Without an application, or with an older version that has no summary, the page works as before and the figures are missing.

The choice of language and appearance is in the cookie `workbench_preferences` of the common domain. The start page makes it, and the
applications follow it and change it. It has nothing else.

## Beside other programs

The project of Docker is `ai-security-workbench`, and its volumes and networks begin with the same name. The workbench has its own
Keycloak and database, and uses the ports 8540 and 8541, so it does not mix with other systems on the same computer.
