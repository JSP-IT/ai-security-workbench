#!/usr/bin/env bash
# Walks through the running workbench in a real browser the way people use it, from application to application, and tells
# what broke. Run with --help for the journeys.
set -euo pipefail

usage() {
  cat <<'TEXT'
Usage: scripts/journeys.sh [options] [journey ...]

Each journey is one person's task that goes through several applications. Start the workbench first. The addresses, the
sign-ins and the language come from its .env, so there is nothing to set.

Journeys (all of them without a name):
  access    every level      every application opens from the start page, signed in
  roles     reader, auditor  see nothing that changes things, also with a direct address; the auditor reads
                             the logs
  widths    administrator    every page fits a phone, a tablet and a wide screen, in Finnish and in English:
                             nothing is cut or on top of another
  language  reader           the applications follow the start page, and the start page follows each application
  links     user             the links of the example open their pages, also when the sign-in comes in between
  figures   every level      the start page shows the figures of every application, and each opens its page
  cluster   user             the work of the workflow is one job of the cluster
  quality   reader           a measurement and its questions, and a comparison when there are two
  signout   every level      signing out of any application ends the sign-in in all of them (with one sign-in)
  desktop   anyone           the downloads and guides of the two desktop programs exist, in both languages
With --write also:
  example   auditor, user    a new assessment starts the workflow, the user corrects a proposal and approves,
                             and the auditor makes it a risk
  critical  auditor, user    a critical risk starts its workflow, the user approves one action and rejects the rest,
                             and the risk itself stays as it was
  weekly    user             the weekly measurement is started by hand, and its result opens in the quality
                             application
  evidence  auditor          a redacted log and an inspection report are added to an assessment and downloaded
                             again

Options:
  --write            also run the journeys that write. The assessments, risks and evidence that they make stay, with
                     "Journey" in their names: use a workbench for trying.
  --pictures FOLDER  save a picture of each step there. A failure always saves one (default: a temporary folder).
  --headed           show the browser
  --list             list the names of the journeys

A journey that needs an application, the example or a sign-in that this workbench does not have is skipped.
WB_ENV_FILE is another settings file than .env. PLAYWRIGHT_CHANNEL is the browser: chrome, msedge or chromium. Without it,
Chrome of this computer is used, and then the browser of Playwright.

The exit code is 0 when nothing failed, 1 when a journey failed and 2 when the journeys could not be started.
TEXT
}

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
for argument in "$@"; do
  case $argument in -h | --help) usage; exit 0 ;; esac
done
command -v node >/dev/null || { echo "Node.js 24 or newer is needed: https://nodejs.org/" >&2; exit 2; }

# After npm ci the library is here. Otherwise only the small library that drives the browser is fetched, once, for the user.
modules=$here/..
if [ ! -d "$modules/node_modules/playwright-core" ]; then
  version=1.66.1
  modules=${XDG_CACHE_HOME:-$HOME/.cache}/ai-security-workbench/playwright-$version
  if [ ! -d "$modules/node_modules/playwright-core" ]; then
    echo "Fetching playwright-core $version into $modules" >&2
    mkdir -p "$modules"
    npm install --silent --no-save --ignore-scripts --prefix "$modules" "playwright-core@$version" >&2 || exit 2
  fi
fi
exec node "$here/journeys.mjs" --modules "$modules" "$@"
