#!/usr/bin/env bash
# Checks the Compose and Caddy files as they are on your own computer and with a domain, without starting anything.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
caddy=$(sed -n 's/^ *image: \(caddy:.*\)$/\1/p' compose.yaml)
empty=$(mktemp)
trap 'rm -f "$empty"' EXIT
export WB_DB_PASSWORD=only-for-this-check
for way in "http workbench.localhost :8540 compose.yaml" "https workbench.example.com - compose.yaml compose.https.yaml"; do
  read -r scheme domain port files <<<"$way"
  [ "$port" != - ] || port=''
  options=()
  for file in $files; do options+=(-f "$file"); done
  WB_URL_SCHEME=$scheme WB_DOMAIN=$domain WB_URL_PORT=$port docker compose --env-file "$empty" "${options[@]}" --profile '*' config --quiet 2>/dev/null ||
    { echo "The Compose files are not valid for $domain"; exit 1; }
  names=()
  for name in home workflows cluster quality audit auth; do
    host=$domain
    [ "$name" = home ] || host=$name.$domain
    names+=(-e "WB_$(echo "$name" | tr '[:lower:]' '[:upper:]')=$scheme://$host$port")
  done
  docker run --rm --network none -v "$PWD/proxy:/p:ro" "${names[@]}" -e WB_URL_SCHEME="$scheme" -e WB_DOMAIN="$domain" -e WB_URL_PORT="$port" \
    "$caddy" caddy validate --adapter caddyfile --config /p/Caddyfile >"$empty.log" 2>&1 || { cat "$empty.log"; rm -f "$empty.log"; exit 1; }
  rm -f "$empty.log"
  echo "$domain: Compose and Caddy files are valid"
done
