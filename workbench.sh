#!/usr/bin/env bash
# AI Security Workbench: starts the applications and connects them. Help: ./workbench.sh help
# The settings and the generated passwords are in the file .env. Do not share it or add it to version control.
set -euo pipefail
umask 077

D=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ENV=${WB_ENV_FILE:-$D/.env}
VERSION=$(cat "$D/VERSION")
ALL="workflows cluster quality audit"
# Only the file has settings: a variable that happens to be in the shell must not change them.
while read -r name; do unset "$name"; done < <(compgen -v WB_ || true)

# ---- Small tools

LANGUAGE_NOW=en
say() { if [ "$LANGUAGE_NOW" = 'fi' ]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi; }
fail() { say "$1" "$2" >&2; exit 1; }

# One value of .env. The file is read, never run.
get() {
  [ -f "$ENV" ] || return 0
  sed -n "s/^$1=//p" "$ENV" | tail -n 1 | sed -e "s/^'\(.*\)'\$/\1/" -e "s/\\\\'/'/g"
}

put() {
  local value
  case "$2" in *[[:cntrl:]\\]*) fail "This value cannot be used: $1" "Tätä arvoa ei voi käyttää: $1" ;; esac
  value=$(printf '%s' "$2" | sed "s/'/\\\\'/g")
  [ ! -f "$ENV" ] || grep -v "^$1=" "$ENV" >"$ENV.new" || true
  printf "%s='%s'\n" "$1" "$value" >>"$ENV.new"
  mv "$ENV.new" "$ENV"
}

random() { # $1 characters, from the set $2
  local out=''
  while [ ${#out} -lt "$1" ]; do out=$out$(head -c 256 /dev/urandom | LC_ALL=C tr -dc "$2"); done
  printf '%s' "${out:0:$1}"
}
secret() { random 40 'A-Za-z0-9'; }
key() { head -c 32 /dev/urandom | base64 | tr -d '\n'; }
# Without the letters and numbers that look alike, because people type it.
password() { random 20 'abcdefghjkmnpqrstuvwxyz23456789' | sed 's/.\{5\}/&-/g; s/-$//'; }

sure() {
  local answer
  [ "${YES:-}" != 1 ] || return 0
  say "$1 Write yes to go on:" "$2 Jatka kirjoittamalla kyllä:"
  read -r answer || answer=''
  case "$answer" in yes | kyllä) ;; *) fail "Nothing was changed." "Mitään ei muutettu." ;; esac
}

is_local() { case "$1" in *.localhost) return 0 ;; *) return 1 ;; esac; }
# Names that no public authority gives a certificate to. Caddy makes it itself, and the applications do not trust it.
own_certificate() { case "$1" in *.internal | *.home.arpa | *.local) return 0 ;; *) return 1 ;; esac; }
has_app() { case ",$(get WB_APPS)," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }

# ---- Settings

need_docker() {
  command -v docker >/dev/null || fail "Docker is not installed: https://docs.docker.com/get-started/get-docker/" "Dockeria ei ole asennettu: https://docs.docker.com/get-started/get-docker/"
  docker info >/dev/null 2>&1 || fail "Docker does not answer. Is it running, and may you use it?" "Docker ei vastaa. Onko se käynnissä, ja onko sinulla oikeus käyttää sitä?"
  local v
  v=$(docker compose version --short 2>/dev/null | sed 's/^v//') || v=''
  case "$v" in
    '' | 1.* | 2.[0-9].* | 2.1[0-9].* | 2.2[0-3].*) fail "Docker Compose 2.24 or newer is needed." "Tarvitaan Docker Compose 2.24 tai uudempi." ;;
  esac
}

check_settings() {
  local a apps
  LC_ALL=C grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$' <<<"$(get WB_DOMAIN)" ||
    fail "The domain must be a name with a dot, for example workbench.example.com." "Verkkotunnuksen pitää olla nimi, jossa on piste, esimerkiksi tyopoyta.example.com."
  LC_ALL=C grep -Eq '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z0-9-]+$' <<<"$(get WB_ADMIN_EMAIL)" ||
    fail "The email address of the administrator is not valid. Use small letters." "Ylläpitäjän sähköpostiosoite ei kelpaa. Kirjoita se pienin kirjaimin."
  case "$(get WB_LANGUAGE)" in fi | en) ;; *) fail "The language is fi or en." "Kieli on fi tai en." ;; esac
  case "$(get WB_SIGN_IN)" in shared | separate) ;; *) fail "The sign-in is shared or separate." "Kirjautuminen on shared tai separate." ;; esac
  if own_certificate "$(get WB_DOMAIN)" && [ "$(get WB_SIGN_IN)" = shared ]; then
    fail "The shared sign-in needs a certificate that the applications trust, and $(get WB_DOMAIN) cannot get one. Use --sign-in separate." \
      "Yhteinen kirjautuminen tarvitsee varmenteen, johon sovellukset luottavat, eikä $(get WB_DOMAIN) voi saada sellaista. Käytä valintaa --sign-in separate."
  fi
  case "$(get WB_AUTH_MASTER)" in '' | open) ;; *) fail "WB_AUTH_MASTER is empty or open." "WB_AUTH_MASTER on tyhjä tai open." ;; esac
  case "$(get WB_MODEL_SOURCE)" in
    ollama | mock) ;;
    external) case "$(get WB_OLLAMA_URL)" in http://* | https://*) ;; *) fail "Give the address of Ollama: --ollama http://..." "Anna Ollaman osoite: --ollama http://..." ;; esac ;;
    *) fail "The source of the model is ollama, external or mock." "Mallin lähde on ollama, external tai mock." ;;
  esac
  case "$(get WB_EXAMPLE)" in true | false) ;; *) fail "WB_EXAMPLE is true or false." "WB_EXAMPLE on true tai false." ;; esac
  apps=$(get WB_APPS)
  [ -n "$apps" ] || fail "Choose at least one application: ${ALL// /, }." "Valitse vähintään yksi sovellus: ${ALL// /, }."
  for a in ${apps//,/ }; do
    case " $ALL " in *" $a "*) ;; *) fail "There is no application $a. The names are ${ALL// /, }." "Sovellusta $a ei ole. Nimet ovat ${ALL// /, }." ;; esac
  done
}

# What follows from the settings and is not in the file.
derive() {
  local domain model
  domain=$(get WB_DOMAIN)
  if is_local "$domain"; then
    export WB_URL_SCHEME=http WB_URL_PORT=:8540 WB_HTTPS=false
  else
    export WB_URL_SCHEME=https WB_HTTPS=true WB_URL_PORT=
    model=$(get WB_HTTPS_PORT)
    [ -z "$model" ] || [ "$model" = 443 ] || export WB_URL_PORT=":$model"
  fi
  if [ "$(get WB_SIGN_IN)" = shared ]; then
    export WB_ISSUER="$WB_URL_SCHEME://auth.$domain$WB_URL_PORT/realms/workbench" WB_LOCAL_LOGIN=false
  else
    export WB_ISSUER='' WB_LOCAL_LOGIN=true
  fi
  # On a server the sign-in service shows only the realm of the workbench. The one for Keycloak itself is closed.
  export WB_AUTH_PATHS='/*'
  if ! is_local "$domain" && [ "$(get WB_AUTH_MASTER)" != open ]; then
    WB_AUTH_PATHS='/realms/workbench /realms/workbench/* /resources/* /admin/workbench/* /admin/realms/workbench /admin/realms/workbench/* /admin/serverinfo'
  fi
  # The workflows refuse the addresses of the computer and its network, except the one that you gave for the model.
  export WB_MODEL_HOST=''
  if [ "$(get WB_MODEL_SOURCE)" = external ]; then WB_MODEL_HOST=,$(get WB_OLLAMA_URL | sed -E 's|^https?://([^/@]*@)?([^/:]+).*|\2|'); fi
  WB_FILES=$(cksum <"$D/proxy/Caddyfile" | tr ' ' -)
  export WB_FILES
  HOME_URL=$WB_URL_SCHEME://$domain$WB_URL_PORT
}

dc() {
  local files=(-f "$D/compose.yaml")
  is_local "$(get WB_DOMAIN)" || files+=(-f "$D/compose.https.yaml")
  [ ! -f "$D/compose.override.yaml" ] || files+=(-f "$D/compose.override.yaml")
  # On a screen Docker shows how it goes. In a log only what matters is wanted.
  [ -t 2 ] || files+=(--progress quiet)
  docker compose --project-directory "$D" --env-file "$ENV" "${files[@]}" "$@"
}
everything() { dc --profile workflows --profile cluster --profile quality --profile audit --profile auth --profile ollama --profile setup "$@"; }

need_env() {
  [ -f "$ENV" ] || fail "The workbench has not been started here yet: ./workbench.sh start" "Työpöytää ei ole vielä käynnistetty täällä: ./workbench.sh start"
  LANGUAGE_NOW=$(get WB_LANGUAGE)
}

new_env() {
  local name language=en
  case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in fi*) language='fi' ;; esac
  : >"$ENV"
  chmod 600 "$ENV"
  printf '%s\n' '# Made by workbench.sh. It has passwords and keys: do not share it, and keep it with the backups.' >"$ENV"
  put WB_LANGUAGE "$language"
  put WB_DOMAIN workbench.localhost
  put WB_EXAMPLE true
  put WB_ORGANIZATION ''
  put WB_APPS "${ALL// /,}"
  put WB_SIGN_IN shared
  put WB_MODEL_SOURCE ollama
  put WB_MODEL gemma3:4b
  put WB_EMBEDDING_MODEL embeddinggemma
  put WB_ADMIN_EMAIL admin@example.com
  put WB_ADMIN_PASSWORD "$(password)"
  put WB_EXAMPLE_PASSWORD "$(password)"
  put WB_SETUP_CODE "$(secret)"
  for name in DB WORKFLOWS_DB CLUSTER_DB AUDIT_DB AUTH_DB AUTH_ADMIN; do put "WB_${name}_PASSWORD" "$(secret)"; done
  for name in WORKFLOWS CLUSTER QUALITY AUDIT; do
    put "WB_${name}_KEY" "$(key)"
    put "WB_${name}_CLIENT_SECRET" "$(secret)"
  done
}

# ---- Commands

usage() {
  if [ "$LANGUAGE_NOW" = 'fi' ]; then
    cat <<'E'
AI Security Workbench. Komennot:
  start [valinnat]    käynnistää ja yhdistää sovellukset; saman voi tehdä uudelleen milloin tahansa
  stop                pysäyttää; tiedot säilyvät
  status              kertoo, mitkä osat ovat käynnissä
  sign-in             näyttää osoitteen ja luodut tunnukset
  admin-password      kertoo työpöydälle ylläpitäjän uuden salasanan, kun se on vaihdettu
  logs [osa]          näyttää lokin
  backup              pysäyttää hetkeksi ja tallentaa kaiken kansioon backups
  check-backup [k]    kokeilee viimeisintä tai kansiossa k olevaa varmuuskopiota koskematta mihinkään
  restore <kansio>    palauttaa varmuuskopion nykyisten tietojen tilalle
  update              varmuuskopioi, hakee tämän version sovellukset ja käynnistää
  remove              poistaa tiedot ja asetukset; varmuuskopiot jäävät
  compose ...         mikä tahansa docker compose -komento

Valinnat ennen ensimmäistä käynnistystä:
  --language fi|en    esimerkin ja sovellusten kieli (oletus: tietokoneen kieli)
  --no-example        ilman esimerkkiyritystä
  --organization NIMI oman organisaation nimi (ilman esimerkkiä)
  --admin-email OS    ylläpitäjän sähköpostiosoite
  --domain NIMI       oma verkkotunnus palvelimella; osoitteet ovat https://
  --sign-in TAPA      shared: yksi kirjautuminen kaikkiin; separate: jokaiseen omansa

Valinnat milloin tahansa:
  --apps LUETTELO     vain nämä sovellukset: workflows,cluster,quality,audit
  --model NIMI        tekoälymalli Ollamasta (oletus gemma3:4b)
  --ollama OSOITE     tietokoneella jo oleva Ollama, esimerkiksi http://host.docker.internal:11434
  --mock              ilman oikeaa mallia: vastaukset ovat aina samaa kokeilutekstiä
  --new-workflows     vaihtaa aiemman version työnkulut uuteen muotoon; vanha jää niiden historiaan
E
  else
    cat <<'E'
AI Security Workbench. Commands:
  start [options]     starts and connects the applications; safe to run again at any time
  stop                stops them; the data stays
  status              tells which parts are running
  sign-in             shows the address and the generated sign-ins
  admin-password      tells the workbench the new password of the administrator after a change
  logs [part]         shows the log
  backup              stops for a moment and saves everything to the folder backups
  check-backup [f]    tries the latest backup, or the one in the folder f, without touching anything
  restore <folder>    puts a backup in the place of the present data
  update              makes a backup, gets the applications of this version and starts them
  remove              removes the data and the settings; the backups stay
  compose ...         any command of docker compose

Options before the first start:
  --language fi|en    the language of the example and of the applications (default: that of the computer)
  --no-example        without the example company
  --organization NAME the name of your own organisation (without the example)
  --admin-email ADDR  the email address of the administrator
  --domain NAME       your own domain on a server; the addresses are https://
  --sign-in WAY       shared: one sign-in for all; separate: one for each application

Options at any time:
  --apps LIST         only these applications: workflows,cluster,quality,audit
  --model NAME        the AI model from Ollama (default gemma3:4b)
  --ollama ADDRESS    an Ollama that you already have, for example http://host.docker.internal:11434
  --mock              without a real model: the answers are always the same trial text
  --new-workflows     gives the workflows of an earlier version their new form; the old one stays in their history
E
  fi
}

start() {
  local first=0 option value a services='' trouble=0 memory new=()
  if [ ! -f "$ENV" ] || [ "$(get WB_STARTED)" != true ]; then first=1; fi
  [ -f "$ENV" ] || new_env
  LANGUAGE_NOW=$(get WB_LANGUAGE)
  while [ $# -gt 0 ]; do
    option=$1
    shift
    case "$option" in
      --language | --organization | --admin-email | --domain | --sign-in | --no-example)
        [ $first = 1 ] || fail "$option can be chosen only before the first start." "Valinnan $option voi tehdä vain ennen ensimmäistä käynnistystä."
        ;;
    esac
    case "$option" in
      --no-example) put WB_EXAMPLE false; continue ;;
      --mock) put WB_MODEL_SOURCE mock; continue ;;
      --new-workflows) new=(-e WB_NEW_WORKFLOWS=true); continue ;;
    esac
    [ $# -gt 0 ] || fail "$option needs a value." "Valinta $option tarvitsee arvon."
    value=$1
    shift
    case "$option" in
      --language) put WB_LANGUAGE "$value"; [ "$value" != 'fi' ] || LANGUAGE_NOW='fi' ;;
      --organization) put WB_ORGANIZATION "$value" ;;
      --admin-email) put WB_ADMIN_EMAIL "$value" ;;
      --domain) put WB_DOMAIN "$value" ;;
      --sign-in) put WB_SIGN_IN "$value" ;;
      --apps) put WB_APPS "$(printf '%s' "$value" | tr -d ' ')" ;;
      --model) put WB_MODEL "$value"; [ "$(get WB_MODEL_SOURCE)" != mock ] || put WB_MODEL_SOURCE ollama ;;
      --ollama) put WB_OLLAMA_URL "$value"; put WB_MODEL_SOURCE external ;;
      *) fail "There is no option $option. Help: ./workbench.sh help" "Valintaa $option ei ole. Ohje: ./workbench.sh help" ;;
    esac
  done
  if [ -z "$(get WB_ORGANIZATION)" ]; then
    if [ "$(get WB_EXAMPLE)" != true ]; then fail "Give the name of your organisation: --organization \"...\"" "Anna organisaatiosi nimi: --organization \"...\""; fi
    if [ "$(get WB_LANGUAGE)" = 'fi' ]; then put WB_ORGANIZATION 'Esimerkkiyritys Oy'; else put WB_ORGANIZATION 'Example Company Ltd'; fi
  fi
  check_settings
  derive
  need_docker

  if [ "$(get WB_MODEL_SOURCE)" = ollama ] && { has_app cluster || has_app workflows; }; then
    memory=$(($(docker info --format '{{.MemTotal}}') / 1048576))
    [ $memory -ge 9500 ] || say \
      "Note: this computer gives Docker $memory MB of memory. With an AI model 12 GB is comfortable. --mock tries the workbench without a model." \
      "Huomaa: Dockerilla on tällä tietokoneella muistia $memory Mt. Tekoälymallin kanssa 12 Gt on sopiva. Valinnalla --mock työpöytää voi kokeilla ilman mallia."
    say "Getting the AI models. The first time takes long: they are several gigabytes." "Haetaan tekoälymallit. Ensimmäinen kerta kestää: ne ovat useita gigatavuja."
    dc up -d --wait ollama
    for value in "$(get WB_MODEL)" "$(get WB_EMBEDDING_MODEL)"; do
      dc exec -T ollama ollama show "$value" >/dev/null 2>&1 || dc exec -T ollama ollama pull "$value" ||
        fail "The model $value could not be fetched." "Mallia $value ei saatu haettua."
    done
  else
    everything rm -sf ollama >/dev/null 2>&1 || true
  fi

  for a in $ALL; do
    if has_app "$a"; then services="$services $a"; fi
  done
  [ "$(get WB_SIGN_IN)" != shared ] || services="$services auth"
  for a in $ALL; do
    if ! has_app "$a"; then
      everything rm -sf "$a" >/dev/null 2>&1 || true
      [ "$a" != cluster ] || everything rm -sf agent >/dev/null 2>&1 || true
    fi
  done
  say "Starting the applications." "Käynnistetään sovellukset."
  # An application that does not start must not stop the others. The setup and the start page tell which one it is.
  # shellcheck disable=SC2086
  dc up -d --wait --wait-timeout 300 proxy $services || trouble=1
  if has_app cluster; then dc up -d agent || trouble=1; fi
  [ -n "$(dc ps -q --status running proxy)" ] || fail "The proxy did not start. See above, or ./workbench.sh logs" "Välityspalvelin ei käynnistynyt. Katso yltä tai komennolla ./workbench.sh logs"
  put WB_STARTED true
  put WB_VERSION "$VERSION"
  say "Connecting them." "Yhdistetään ne toisiinsa."
  dc run --rm -T ${new[@]+"${new[@]}"} setup || trouble=1

  say "The workbench is at $HOME_URL" "Työpöytä on osoitteessa $HOME_URL"
  say "The sign-ins: ./workbench.sh sign-in" "Tunnukset: ./workbench.sh sign-in"
  [ $trouble = 0 ] || fail "Something did not start or was not connected. See above. Running start again is safe." "Jokin osa ei käynnistynyt tai jäi yhdistämättä. Katso yltä. Käynnistyksen voi tehdä turvallisesti uudelleen."
}

sign_in() {
  local label
  derive
  label=$(get WB_ADMIN_EMAIL)
  say "Address:        $HOME_URL" "Osoite:         $HOME_URL"
  say "Administrator:  $label  $(get WB_ADMIN_PASSWORD)" "Ylläpitäjä:     $label  $(get WB_ADMIN_PASSWORD)"
  if [ "$(get WB_EXAMPLE)" = true ]; then
    say "Reader:         viewer@example.com   $(get WB_EXAMPLE_PASSWORD)" "Lukija:         viewer@example.com   $(get WB_EXAMPLE_PASSWORD)"
    say "Auditor:        auditor@example.com  $(get WB_EXAMPLE_PASSWORD)" "Auditoija:      auditor@example.com  $(get WB_EXAMPLE_PASSWORD)"
    say "User:           user@example.com     $(get WB_EXAMPLE_PASSWORD)" "Käyttäjä:       user@example.com     $(get WB_EXAMPLE_PASSWORD)"
  fi
  say "These are the passwords made at the first start. The ones that have been changed later are not here." "Nämä ovat ensimmäisessä käynnistyksessä luodut salasanat. Myöhemmin vaihdetut eivät näy tässä."
}

# After the password has been changed, the workbench needs the new one for making connections and renewing their keys.
admin_password() {
  local email password old
  old=$(get WB_ADMIN_EMAIL)
  say "Tell here the sign-in that an administrator has now. This changes nothing in the applications." "Kerro tässä ylläpitäjän nykyinen kirjautuminen. Tämä ei muuta sovelluksissa mitään."
  say "Email (Enter: $old):" "Sähköpostiosoite (Enter: $old):"
  read -r email || email=''
  say "Password (it is not shown):" "Salasana (se ei näy):"
  read -rs password || [ -n "$password" ] || password=''
  [ -n "$password" ] || fail "Nothing was changed." "Mitään ei muutettu."
  cp "$ENV" "$ENV.previous"
  put WB_ADMIN_PASSWORD "$password"
  if [ -n "$email" ]; then put WB_ADMIN_EMAIL "$email"; fi
  if ! (check_settings); then mv "$ENV.previous" "$ENV"; exit 1; fi
  rm -f "$ENV.previous"
  say "Saved. Now run ./workbench.sh start" "Tallennettu. Suorita nyt ./workbench.sh start"
}

project() { dc config --format json | sed -n 's/^  "name": "\(.*\)",\{0,1\}$/\1/p' | head -n 1; }
SAVED="db audit quality agent proxy state page"
helper() { # $1 command inside, the rest are options of docker run
  local p command=$1 volume
  shift
  p=$(project)
  local options=(--rm -i --network none --read-only --memory 256m)
  for volume in $SAVED; do options+=(-v "${p}_$volume:/v/$volume"); done
  docker run "${options[@]}" "$@" node:26-alpine sh -c "$command"
}

# The start page tells the administrator when the latest backup is old.
note_backup() { # $1 the day
  helper "printf '{\"on\":\"%s\"}' '$1' >/v/page/backup.json && chmod 644 /v/page/backup.json" </dev/null || true
}

backup() {
  local folder running
  derive
  need_docker
  folder=$D/backups/$(date +%Y-%m-%d-%H%M%S)
  mkdir -p "$D/backups"
  mkdir "$folder"
  # The applications stand still, so that the files and the databases are from the same moment.
  running=$(dc ps --services --status running)
  everything stop
  if helper "tar -cf - -C /v ." | gzip >"$folder/data.tar.gz" && gzip -t "$folder/data.tar.gz"; then
    cp "$ENV" "$folder/env"
    printf '%s\n' "$(get WB_VERSION)" >"$folder/version"
    note_backup "$(date +%Y-%m-%d)"
    say "Saved to $folder. It has the passwords and keys too: keep it in a safe place." "Tallennettu kansioon $folder. Siinä ovat myös salasanat ja avaimet: säilytä se turvallisessa paikassa."
  else
    rm -f "$folder/data.tar.gz"
    rmdir "$folder"
    # shellcheck disable=SC2086
    [ -z "$running" ] || everything up -d --no-recreate --wait $running
    fail "The backup did not succeed." "Varmuuskopiointi ei onnistunut."
  fi
  # shellcheck disable=SC2086
  if [ -n "$running" ] && [ "${1:-}" != stay ]; then everything up -d --no-recreate --wait $running; fi
}

# Tries a backup without touching the workbench: the databases are started beside it from the copy and read to the end.
CHECKING=''
end_check() {
  [ -n "$CHECKING" ] || return 0
  docker rm -f "$CHECKING" >/dev/null 2>&1 || true
  docker volume rm "$CHECKING" >/dev/null 2>&1 || true
  CHECKING=''
}
check_backup() {
  local folder=${1:-} part parts image name i bad=''
  [ -n "$folder" ] || folder=$(find "$D/backups" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort | tail -n 1) || true
  if [ -f "$folder/env" ]; then LANGUAGE_NOW=$(sed -n "s/^WB_LANGUAGE='\(.*\)'/\1/p" "$folder/env"); fi
  [ -n "$folder" ] || fail "There is no backup yet: ./workbench.sh backup" "Varmuuskopiota ei ole vielä: ./workbench.sh backup"
  for part in env version data.tar.gz; do
    [ -s "$folder/$part" ] || fail "The backup $folder has no file $part." "Varmuuskopiosta $folder puuttuu tiedosto $part."
  done
  need_docker
  say "Checking $folder. The workbench keeps running." "Tarkistetaan $folder. Työpöytä pysyy käynnissä."
  gzip -t "$folder/data.tar.gz" 2>/dev/null || fail "The file data.tar.gz is damaged." "Tiedosto data.tar.gz on vaurioitunut."
  parts=$(gzip -dc "$folder/data.tar.gz" | tar -tf - | cut -d/ -f2 | sort -u)
  for part in $SAVED; do
    grep -qx "$part" <<<"$parts" || fail "The part $part is missing from the backup." "Varmuuskopiosta puuttuu osa $part."
  done

  CHECKING=workbench-check-$$
  trap end_check EXIT
  docker volume create "$CHECKING" >/dev/null
  gzip -dc "$folder/data.tar.gz" | docker run --rm -i --network none --read-only --memory 256m -v "$CHECKING:/v" node:26-alpine tar -xf - -C /v ./db ./quality
  image=$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' "$D/compose.yaml")
  docker run -d --name "$CHECKING" --network none --memory 384m -v "$CHECKING:/v" -e PGDATA=/v/db/18/docker "$image" >/dev/null
  i=0
  until docker exec "$CHECKING" pg_isready -q -U postgres >/dev/null 2>&1; do
    i=$((i + 1))
    [ $i -lt 60 ] || fail "The databases of the backup do not start." "Varmuuskopion tietokannat eivät käynnisty."
    sleep 1
  done
  for name in workflows cluster audit auth; do
    docker exec "$CHECKING" pg_dump -U postgres "$name" >/dev/null 2>&1 || bad="$bad $name"
  done
  docker run --rm --network none --read-only --memory 256m -v "$CHECKING:/v" node:26-alpine node --no-warnings -e '
    const { readdirSync } = require("node:fs"), { DatabaseSync } = require("node:sqlite");
    for (const file of readdirSync("/v/quality").filter((f) => /\.(db|sqlite)$/.test(f))) {
      const [row] = new DatabaseSync(`/v/quality/${file}`).prepare("PRAGMA integrity_check").all();
      if (row.integrity_check !== "ok") process.exit(1);
    }' >/dev/null 2>&1 || bad="$bad quality"
  [ -z "$bad" ] || fail "These databases cannot be read to the end:$bad" "Näitä tietokantoja ei voi lukea loppuun:$bad"
  end_check
  say "The backup is whole, and its databases can be read to the end. It is of the version $(cat "$folder/version")." "Varmuuskopio on ehjä, ja sen tietokannat voi lukea loppuun. Se on versiosta $(cat "$folder/version")."
}

restore() {
  local folder=${1:-}
  if [ -f "$folder/env" ]; then LANGUAGE_NOW=$(sed -n "s/^WB_LANGUAGE='\(.*\)'/\1/p" "$folder/env"); fi
  [ -f "$folder/env" ] && [ -f "$folder/data.tar.gz" ] || fail "Give the folder of a backup: ./workbench.sh restore backups/..." "Anna varmuuskopion kansio: ./workbench.sh restore backups/..."
  [ "$(cat "$folder/version")" = "$VERSION" ] || say "The backup is from the version $(cat "$folder/version") and this is $VERSION." "Varmuuskopio on versiosta $(cat "$folder/version"), ja tämä on $VERSION."
  gzip -t "$folder/data.tar.gz"
  need_docker
  sure "The present data of the workbench is replaced with the backup." "Työpöydän nykyiset tiedot korvataan varmuuskopiolla."
  if [ -f "$ENV" ]; then
    derive
    everything down
    cp "$ENV" "$ENV.previous"
  fi
  cp "$folder/env" "$ENV"
  chmod 600 "$ENV"
  derive
  everything create >/dev/null
  gzip -dc "$folder/data.tar.gz" | helper "find /v -mindepth 2 -delete; tar -xf - -C /v"
  note_backup "$(date -r "$folder/data.tar.gz" +%Y-%m-%d)"
  # They were made only for their volumes.
  everything rm -f setup auth ollama >/dev/null
  start
}

update() {
  if [ "${1:-}" != --no-backup ]; then backup stay; fi
  derive
  need_docker
  everything pull --policy always
  start
}

remove() {
  derive
  need_docker
  sure "All the data and settings of the workbench are removed from this computer. The backups stay." "Kaikki työpöydän tiedot ja asetukset poistetaan tältä tietokoneelta. Varmuuskopiot jäävät."
  everything down --volumes --remove-orphans
  rm -f "$ENV"
  say "Removed." "Poistettu."
}

command=${1:-help}
[ $# -eq 0 ] || shift
if [ "${1:-}" = --yes ]; then YES=1; shift; fi
if [ -f "$ENV" ]; then LANGUAGE_NOW=$(get WB_LANGUAGE); else case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in fi*) LANGUAGE_NOW='fi' ;; esac; fi
case "$command" in
  start) start "$@" ;;
  stop) need_env; derive; everything stop ;;
  status) need_env; derive; everything ps -a --format 'table {{.Service}}\t{{.Status}}' ;;
  sign-in) need_env; sign_in ;;
  admin-password) need_env; admin_password ;;
  logs) need_env; derive; everything logs --tail 200 "$@" ;;
  backup) need_env; backup ;;
  check-backup) check_backup "$@" ;;
  restore) restore "$@" ;;
  update) need_env; update "$@" ;;
  remove) need_env; remove ;;
  compose) need_env; derive; everything "$@" ;;
  help | -h | --help) usage ;;
  *) usage >&2; exit 1 ;;
esac
