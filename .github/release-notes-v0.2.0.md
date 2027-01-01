The start page now tells what needs attention, a person decides on each proposal of the AI by itself, and a critical risk starts a workflow of its own.

## New

- **The start page shows what needs attention**: critical risks, approvals, late corrections, failed messages, keys that end soon and an old backup. Everybody sees only what they may see in the applications, and nothing is copied or stored.
- **Proposals are decided one by one.** Correct, approve or reject each of them. The code and the severity come from the assessment, and neither the model nor the person who decides can change them.
- **A workflow for critical risks.** It looks up the guideline and proposes actions. The approved ones come back to Security Audit Toolkit as one finding. The risk itself does not change.
- **The weekly measurement is compared with an approved baseline**, so a slow decline is seen too.
- **The desktop programs give summaries without the values that were found.** Add them to an assessment as evidence. They do not prove that a document has no personal data.
- `./workbench.sh check-backup` tells whether a backup can be used.

With AI Workflow Toolkit 0.3.0, Distributed AI Framework 0.3.0, RAG Quality Studio 0.3.0 and Security Audit Toolkit 0.3.0.

## Updating

Get the new version and run `./workbench.sh update`, which takes a backup first. See the [installation guide](https://github.com/JSP-IT/ai-security-workbench/blob/v0.2.0/docs/installation.md). The workflows that you have stay as they are. `./workbench.sh start --new-workflows` takes the new ones into use, and the earlier versions stay in the history.

For a new workbench, start with the [README](https://github.com/JSP-IT/ai-security-workbench#readme). You need Docker with Compose 2.24 or newer.
