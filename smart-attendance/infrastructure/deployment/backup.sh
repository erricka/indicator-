#!/usr/bin/env bash
# Backs up KHCOLO Atten running under docker compose:
#   - the central database and EVERY company database (one dump each, custom format)
#   - the API storage volume (JWT signing keys, uploaded attachments and photos)
#
# Usage:  infrastructure/deployment/backup.sh [backup-dir]    (default: ./backups)
# Run it from cron, e.g. daily at 01:30:
#   30 1 * * * /srv/khcolo/infrastructure/deployment/backup.sh /srv/backups >> /var/log/khcolo-backup.log 2>&1
# Keeps the last KEEP_DAYS days of backups (default 14). Copy them off the server too.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_DIR="${COMPOSE_DIR:-$HERE/../docker}"
OUT_ROOT="${1:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$OUT_ROOT/$STAMP"
mkdir -p "$OUT"

compose() { docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.yml" "$@"; }
# Credentials come from the postgres container's own environment.
psql_in() { compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$0"' "$1"; }

central="$(compose exec -T postgres sh -c 'printf %s "$POSTGRES_DB"')"
prefix="$(grep -E '^TENANT_DB_PREFIX=' "$COMPOSE_DIR/.env" 2>/dev/null | cut -d= -f2- || true)"
prefix="${prefix:-tenant_}"

mapfile -t companies < <(psql_in "select datname from pg_database where datname like '${prefix}%' order by 1")
databases=("$central" "${companies[@]}")

for db in "${databases[@]}"; do
  [ -n "$db" ] || continue
  compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$0"' "$db" < /dev/null > "$OUT/$db.dump"
  echo "dumped $db ($(du -h "$OUT/$db.dump" | cut -f1))"
done
count=${#databases[@]}

# Signing keys and uploads. Losing the keys signs everyone out; losing uploads loses attachments.
compose exec -T api tar -C /var/www/html -czf - storage/jwt storage/app < /dev/null > "$OUT/storage.tar.gz"
echo "archived storage ($(du -h "$OUT/storage.tar.gz" | cut -f1))"

( cd "$OUT" && sha256sum ./* > SHA256SUMS )
echo "backup complete: $count databases in $OUT"

find "$OUT_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_DAYS" -print -exec rm -r -- {} +
