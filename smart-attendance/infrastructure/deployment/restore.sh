#!/usr/bin/env bash
# Restores a backup made by backup.sh into the running docker compose stack.
#
# Usage:  infrastructure/deployment/restore.sh <backup-dir> [database ...]
#   With no database names, restores every *.dump in the folder and the storage archive.
#   With names (e.g. tenant_acme), restores only those databases: use this to bring
#   back one company without touching the others.
#
# Each restored database is dropped and re-created from the dump. Stop the
# api and scheduler containers first so nothing writes during the restore:
#   docker compose stop api scheduler web
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_DIR="${COMPOSE_DIR:-$HERE/../docker}"
SRC="${1:?Usage: restore.sh <backup-dir> [database ...]}"
shift || true
compose() { docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.yml" "$@"; }

[ -f "$SRC/SHA256SUMS" ] && ( cd "$SRC" && sha256sum --quiet -c SHA256SUMS ) && echo "checksums OK"

if [ "$#" -gt 0 ]; then dbs=("$@"); else mapfile -t dbs < <(cd "$SRC" && ls -- *.dump | sed 's/\.dump$//'); fi

for db in "${dbs[@]}"; do
  [ -f "$SRC/$db.dump" ] || { echo "no dump for $db in $SRC" >&2; exit 1; }
  echo "restoring $db"
  compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists --force "$0" && createdb -U "$POSTGRES_USER" "$0"' "$db"
  compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$0" --no-owner --exit-on-error' "$db" < "$SRC/$db.dump"
done

if [ "$#" -eq 0 ] && [ -f "$SRC/storage.tar.gz" ]; then
  echo "restoring storage (keys and uploads)"
  compose run --rm --no-deps -T --entrypoint sh api -c 'tar -C /var/www/html -xzf - && chown -R www-data:www-data /var/www/html/storage' < "$SRC/storage.tar.gz"
fi

echo "restore complete. Start the stack again: docker compose up -d"
