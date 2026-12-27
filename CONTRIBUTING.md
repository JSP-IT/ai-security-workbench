# Contributing

Bug reports, translations, documentation and code are welcome. Report security problems privately, as [SECURITY.md](SECURITY.md)
tells. A change inside one application belongs to its own repository.

## Setting up

You need Docker with Compose 2.24 or newer, and Node.js 24 or newer for the tests. The workbench itself needs only Docker.

```bash
npm ci
npm run lint
npm test                             # the files that the setup writes, and the example: no Docker
scripts/check.sh                     # the Compose and Caddy files
```

The other tests need a running workbench with the example:

```bash
./workbench.sh start --mock
npm run test:example                 # decides the waiting approval, so once for each installation
npx playwright install chromium      # once, or use PLAYWRIGHT_CHANNEL=chrome
npm run test:page
scripts/journeys.sh --write          # people's tasks through the applications, in the browser
npm run test:keycloak                # only with the shared sign-in
npm run test:operations              # stops and starts applications, and restores a backup
```

`npm run test:server` starts a second workbench with a domain of its own and https, and removes it. Stop the first one before it if
there is little memory.

The journeys (`scripts/journeys.sh --help`) are the test of the whole: each one is a person's task that goes through several
applications with the same links and buttons as people use. They read `.env` themselves, work with both ways to sign in and in both
languages, and skip what the workbench does not have. A failure saves a picture. `widths` marks what is cut, or on top of something
else, in red. All of them take about three minutes. A fault in an application is not hidden with an exception: it is reported to the
application.

To start from the beginning: `./workbench.sh remove --yes`. A second installation for tests, which leaves your own alone:
`COMPOSE_PROJECT_NAME=wb-test WB_ENV_FILE=$PWD/.env.test ./workbench.sh start`. The ports are the same, so stop the other one first.

To try a build of an application, put its image in `compose.override.yaml` ([Settings](docs/configuration.md#changing-the-containers)).

## Where things are

| | |
| --- | --- |
| `workbench.sh` | The commands |
| `compose.yaml` | The containers and every version |
| `proxy/Caddyfile` | The addresses |
| `setup/prepare.mjs` | Writes the realm of Keycloak and the settings of the agent before they start |
| `setup/setup.mjs` | Makes the connections and the example after the start |
| `example/` | The invented company: the assessment, the guidelines, the questions and the workflow |
| `site/` | The start page |
| `scripts/screenshots.mjs` | Takes the pictures of `docs/screenshots/` from a new installation. The top of the file tells how |
| `scripts/journeys.mjs`, `scripts/layout.mjs` | The journeys, and the check of the layout that they do in each page |

## Rules

- **Public interfaces only.** The setup never writes to a database, and an application is never changed from here. What is missing in an
  application is asked for there.
- **Every application works alone.** Nothing here may make one need another.
- **Starting again is safe.** Every step of the setup looks first at what is there. A step that fails tells it, and the others go on.
- **No secret** in the output, in a file of the repository or in a public place. No default passwords.
- **No** telemetry, CDNs or web fonts. The start page has no inline scripts or styles.
- **Texts** in English and in Finnish, always both, in plain language.
- **Accessibility:** labels, keyboard use, never colour alone. axe checks the page in both appearances and on a phone.
- **All six applications are equal** on the start page and in the documents.
- **Dependencies:** none in what runs, and as few as possible in the tests.
- Commit messages are plain English sentences.
