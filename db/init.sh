#!/bin/sh
# Runs once, when the server is empty: a database and a user for each application. An application that is left out has
# them too, so that it can be added later. No user can open the database of another one.
set -eu
for app in workflows cluster audit auth; do
  name=$(echo "$app" | tr '[:lower:]' '[:upper:]')_PASSWORD
  password=$(printenv "$name")
  psql -v ON_ERROR_STOP=1 -v app="$app" -v password="$password" --username postgres <<'SQL'
CREATE ROLE :"app" LOGIN PASSWORD :'password';
CREATE DATABASE :"app" OWNER :"app";
REVOKE CONNECT ON DATABASE :"app" FROM PUBLIC;
SQL
done
psql -v ON_ERROR_STOP=1 --username postgres -c 'REVOKE CONNECT ON DATABASE postgres FROM PUBLIC'
