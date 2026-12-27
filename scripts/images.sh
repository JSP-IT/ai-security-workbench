#!/usr/bin/env bash
# Prints the images of the workbench, one on a line. It fails if the list cannot be made or an application is not on it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
empty=$(mktemp)
trap 'rm -f "$empty"' EXIT
export WB_DB_PASSWORD=only-for-this-list
images=$(docker compose --env-file "$empty" -f compose.yaml --profile '*' config --images 2>"$empty.log") || { cat "$empty.log" >&2; rm -f "$empty.log"; exit 1; }
rm -f "$empty.log"
version='[0-9]+\.[0-9]+\.[0-9]+'
for name in ai-workflow-toolkit distributed-ai-framework-controller distributed-ai-framework-agent rag-quality-studio security-audit-toolkit; do
  grep -Eqx "ghcr\.io/jsp-it/$name:$version" <<<"$images" || { echo "The image of $name is not on the list with a version" >&2; exit 1; }
done
sort -u <<<"$images"
