# Installation

## What you need

- Docker with Compose 2.24 or newer: Docker Engine on Linux, or Docker Desktop on Windows (with WSL 2) and macOS.
- A shell that runs `bash`. On Windows it is the one of WSL.
- Memory: 12 GB with the default model, 4 GB without a model. See [the numbers](#memory).
- About 12 GB of disk space with the default model.

## On your own computer

```bash
git clone https://github.com/JSP-IT/ai-security-workbench.git
cd ai-security-workbench
./workbench.sh start
```

You can also unpack a [release](https://github.com/JSP-IT/ai-security-workbench/releases) instead of cloning.

The first start takes several minutes, because it downloads the applications and the models. It makes the file `.env` with
generated passwords and keys, starts everything, connects the applications and makes the example. Then open
<http://workbench.localhost:8540>. <http://localhost:8540> leads there too.

Names that end with `.localhost` always mean your own computer, so nothing has to be added to a name server. Chrome, Edge and
Firefox know this by themselves. Safari may need the names in `/etc/hosts`:

```text
127.0.0.1 workbench.localhost workflows.workbench.localhost cluster.workbench.localhost quality.workbench.localhost audit.workbench.localhost auth.workbench.localhost
```

Choose the language of the example with `--language fi` or `--language en`. Without the option it is that of your computer.

### Without a model

`./workbench.sh start --mock` uses the mock model of the cluster. Every connection works as with a real one, but the texts are
trial text that begins with `[mock]`. To take a real model into use later, run `./workbench.sh start --model gemma3:4b`. The search of
the guidelines then needs the documents again: see [Settings](configuration.md#the-model).

### Without the example

```bash
./workbench.sh start --no-example --organization "Your Company Ltd" --admin-email you@example.com
```

The applications are connected, and the workflow *From assessment to proposals* waits for your first completed assessment. Add
your own guidelines to the knowledge collection of AI Workflow Toolkit.

These choices are made before the first start. To make another choice later, remove the installation with
`./workbench.sh remove` and start again.

## On a server with your own domain

1. Choose a domain, for example `workbench.example.com`. Add these names to your name server, all leading to the server:
   `workbench.example.com`, `workflows.workbench.example.com`, `cluster.workbench.example.com`, `quality.workbench.example.com`,
   `audit.workbench.example.com` and `auth.workbench.example.com`. One wildcard record `*.workbench.example.com` does the last five.
2. Open the ports 80 and 443 to the server.
3. Start:

   ```bash
   ./workbench.sh start --domain workbench.example.com --no-example --organization "Your Company Ltd" --admin-email you@example.com
   ```

4. See the sign-in of the administrator with `./workbench.sh sign-in`, sign in, and change the password.
   Then tell the new one to the workbench with `./workbench.sh admin-password`: it needs it for
   [renewing the keys](people.md#the-password-of-the-administrator) of the connections.

Caddy gets the certificates and renews them. The domain is chosen before the first start, because the addresses of the
applications are also in the sign-in service. To change it later, [move the contents into a new installation](moving.md#the-contents-into-a-new-installation).

The example can be started on a server too. Its passwords are generated for your installation, but it is meant for trying: use
`--no-example` for real work. The start page of a server does not show passwords.

### Inside a company network

A name that ends with `.internal` or `.home.arpa` gets a certificate that Caddy makes itself. The browsers do not know it before you
add the root certificate to them. The applications do not know it either, so this works only with `--sign-in separate`. The
workflows then measure the search through the inside of the network, and the links in their results do not open: find the run in
RAG Quality Studio.

## Updating

Get the new version of this repository with `git pull`, or unpack the new release over the old one. Then:

```bash
./workbench.sh update
```

It makes a backup, gets the applications of the new version and starts them. The versions are in
[compose.yaml](../compose.yaml) and nowhere else. The [changelog](../CHANGELOG.md) tells what changes.

Your workflows stay as they are. To take the workflows of the new version into use, see
[how it works](how-it-works.md).

An application changes its database to the form of the new version, so going back means restoring the backup with the old
version of this repository.

## Backups

```bash
./workbench.sh backup
./workbench.sh restore backups/2026-12-27-180000
```

A backup stops the applications for a moment, so that everything is from the same time. It has the databases, the files, the
settings and the keys, but not the models, which can be downloaded again. **It opens everything:** keep it in a safe place, and
copy it to another computer.

`restore` puts a backup in the place of the present data, after a question. It also works on a new computer: see
[Moving to another computer or address](moving.md).

### Trying a backup

```bash
./workbench.sh check-backup
./workbench.sh check-backup backups/2026-12-27-180000
```

This tells whether a backup can be used, without touching the workbench, which keeps running. It unpacks the databases to a
place of their own, starts them from the copy without a network and reads every one to the end, and then removes the copy.
Without a folder it takes the latest backup. It needs free space on the disk for the databases. It does not compare the contents with the
present data, so try a real `restore` on another computer now and then too.

### Making backups by a schedule

The workbench does not make backups by itself. On a server let the system do it, for example with `crontab -e`:

```cron
30 2 * * 0  cd /srv/ai-security-workbench && ./workbench.sh backup && ./workbench.sh check-backup
0  3 1 * *  cd /srv/ai-security-workbench && ./workbench.sh start
```

The second line renews the [keys of the connections](how-it-works.md#the-keys-last-for-a-year) in time. Both need the rights to use
Docker. Old backups are not removed: decide yourself how many you keep, and copy them to another computer.

An administrator who is signed in to an application sees on the start page when the latest backup is over a week old, when a key
ends within 30 days, and when messages between the applications have not been delivered.

## Removing

`./workbench.sh remove` removes the data, the models and the settings after a question. The backups stay in the folder `backups`.

## Memory

Measured on Linux after the first start with the example, with the mock model and the shared sign-in:

| Part | Memory in use | Limit |
| --- | --- | --- |
| Keycloak, the shared sign-in | 500 MB, for a moment 640 MB | 768 MB |
| Security Audit Toolkit | 160 MB | 512 MB |
| PostgreSQL | 115 MB | 384 MB |
| AI Workflow Toolkit | 85 MB | 768 MB |
| Distributed AI Framework | 70 MB, and 20 MB for the agent | 192 MB and 512 MB |
| RAG Quality Studio | 60 MB | 640 MB |
| Caddy | 35 MB, in busy use 95 MB | 192 MB |
| Together | about 1 GB | |
| The language model | its size and about 1 GB more | 6 GB, `WB_OLLAMA_MEMORY` |

With separate sign-ins, AI Workflow Toolkit and RAG Quality Studio take 128 MB for a moment for each password that they check.

## When something does not work

- `./workbench.sh status` tells which parts run, and `./workbench.sh logs workflows` shows the log of one. The names are `workflows`,
  `cluster`, `agent`, `quality`, `audit`, `auth`, `db`, `proxy` and `ollama`.
- Running `./workbench.sh start` again is always safe. It does what was left undone, and tells what did not succeed.
- *The sign-in of the administrator was not accepted*: the password has been changed. See
  [The password of the administrator](people.md#the-password-of-the-administrator).
- *Port is already allocated*: another program uses the port 8540 or 8541.
- The start page says that an application does not answer: the others go on working. Look at its log.
