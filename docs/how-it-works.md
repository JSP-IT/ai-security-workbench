# How it works

```mermaid
flowchart LR
  person([You check a file first]) -.-> audit & workflows
  subgraph workbench [Workbench]
    audit[Security Audit Toolkit] -- completed assessment, critical risk --> workflows[AI Workflow Toolkit]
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
4. makes the knowledge collection and two workflows: one for a completed assessment and one for a critical risk, each with a
   webhook as its trigger,
5. gives the addresses and the secrets of the two webhooks to Security Audit Toolkit,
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
| 3 | A person | AI Workflow Toolkit | A decision on each proposal, and the ones that the person corrected |
| 4 | AI Workflow Toolkit | Security Audit Toolkit | The approved findings as a file, with an import token |

- **The severity** comes from the assessment by a rule: a requirement that is not met is high when its weight is 3 and medium
  otherwise, and one that is met in part is one step lower. The model only writes a text.
- **The person has the last word, on each proposal.** A person corrects the title or the text, and approves or rejects every
  proposal by itself. Only the approved ones go on, and nothing can be sent before all of them have a decision.
- **A proposal stays with its gap.** The code, the severity and the category come from the assessment with it, and the person who
  decides cannot change them. Nothing is found out from headings in a text.
- **Nothing goes round.** The webhook tells only about completed assessments and critical risks. An import makes neither, so
  what comes back starts no workflow. A test checks this.
- **The model has no rights.** It gets texts and gives a text. It cannot send, approve or change anything.
- **The same report twice** makes one import, because the receiver knows its checksum.

## The way of a critical risk

When somebody makes a risk critical in Security Audit Toolkit, or adds one that is, another webhook tells its number, title,
category, score and date. It has no description, no names and no evidence. The workflow *Actions for a critical risk*

1. goes on only if the risk is critical and still open,
2. looks up the guideline of the company and asks the model for actions, one on each line,
3. lets a person correct each action and approve or reject it,
4. sends the approved ones back as **one** finding, whose severity is always medium.

The risk itself does not change: nothing closes it, accepts it or gives it another severity, and no action is added to it. A person
does that in Security Audit Toolkit, with the finding beside it. Because the finding is not critical, it cannot start the same
workflow again. The application tells about a risk when it becomes critical or is opened again, not every time when it is saved.

## The weekly measurement

In the example, the workflow *Weekly check of search quality* runs every Monday at six. RAG Quality Studio asks the search its test
questions and compares the answers with the **approved baseline**: a measurement that a person has found good enough. So a search
that gets a little worse every week is noticed too. The limits are in RAG Quality Studio, on the page of the dataset.

When the limits are met, the workflow only tells the result. When they are not, a person decides on each thing that got worse, and the
approved ones go to Security Audit Toolkit. The severity is written in the workflow: high for a question that is marked critical
and medium for the others, until you change it. If the change was wanted, reject them and approve the new measurement as the
baseline.

The setup approves the first measurement of the example, so that there is something to compare with. In your own use a person does
it: a program can measure, but it cannot approve. The measurement tells whether the right guideline is found. It does not
prove that an answer is right.

It comes from a ready example in AI Workflow Toolkit. For your own knowledge, make a dataset of your own questions in RAG Quality
Studio, and use the same example with it. The connections are ready also without the example company.

## Workflows of an earlier version

An update does not change your workflows. When there is a newer form of them, `./workbench.sh start` says so, and

```bash
./workbench.sh start --new-workflows
```

takes it into use: the workflow for completed assessments and the weekly one get a new version, and the workflow for critical risks is
added. The webhooks, the schedule and the earlier runs stay. What you had changed yourself is not in the new version, but it is in
the history of the workflow (**Versions**), where you can take it back. Decide on waiting approvals first, or later: a run always ends
with the version that it began with.

## Files for other applications

Three results can go on to an application of [Business Suite](https://github.com/JSP-IT/jsp-business-suite), if you use it. The
workbench is not connected to it and needs nothing from it: a person saves a file here and opens it there, and nothing comes back.

| From | What a person does here | To |
| --- | --- | --- |
| AI Workflow Toolkit | Approves the quotation draft that a workflow made of a customer's request | Quotation Calculator |
| AI Workflow Toolkit | Approves the draft minutes that a workflow made of the notes of a meeting | Meeting Minutes |
| Security Audit Toolkit | Chooses corrective actions under **Actions** | Project Management, or Business Checklists for small ones |

The workflows are under *Templates* in AI Workflow Toolkit. Its guide tells
[what the files have](https://github.com/JSP-IT/ai-workflow-toolkit/blob/main/docs/business-suite-files.md), and the guide of Security
Audit Toolkit tells [the same about the actions](https://github.com/JSP-IT/security-audit-toolkit/blob/main/docs/corrective-actions.md).

## The two desktop programs

Document Privacy Studio and Local Redact Studio are not connected to the workbench, on purpose: they never use the network. Use
them before you give a file to a workflow, or add a picture or a log to an assessment as evidence. You move the file yourself.

Both can save a summary without any values or file names, when you have gone through the result: what kind of a file it was,
what was checked, and how many things were found. Add it to Security Audit Toolkit under **Imports**. It supports other evidence, but
it does not prove that everything was found.

- Document Privacy Studio reads DOCX, XLSX, PPTX, ODT and PDF files, and only tells what it finds. In a PDF it does not read pictures, such
  as scanned papers, and it does not notice text that is under a black box.
- Local Redact Studio covers areas of PNG and JPEG pictures and parts of plain text files, and saves a copy.

Their guides tell what to use for what, and what neither of them does:
[documents](https://github.com/JSP-IT/document-privacy-studio/blob/main/docs/safe-sharing.md),
[pictures and logs](https://github.com/JSP-IT/local-redact-studio/blob/main/docs/safe-sharing.md).

## ConfidentialPath

ConfidentialPath is a gateway that decides by rules which models may see which data. It is not one of the six applications, and
the workbench does not need it. If you have one, an administrator can add it in AI Workflow Toolkit under **Connections**, as its
[own kind of connection](https://github.com/JSP-IT/ai-workflow-toolkit/blob/main/docs/integrations.md#confidentialpath) with its
own key. The setup does not do this.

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
