#!/bin/sh
# Starts one role of the API image: api (php-fpm), queue or scheduler.
# The api role also prepares the databases and keys, so start it first.
set -eu
cd /var/www/html

: "${APP_KEY:?APP_KEY is not set. Generate one with: docker compose run --rm --no-deps api php artisan key:generate --show}"

# Everything except the php-fpm master runs as www-data, so files it writes
# (logs, caches, keys, uploads) stay readable by the workers.
as_app() { su-exec www-data "$@"; }
chown -R www-data:www-data storage bootstrap/cache

echo "Waiting for PostgreSQL at ${DB_HOST:-postgres}:${DB_PORT:-5432}..."
i=0
until php -r 'try { new PDO("pgsql:host=".getenv("DB_HOST").";port=".(getenv("DB_PORT") ?: 5432).";dbname=".getenv("DB_DATABASE"), getenv("DB_USERNAME"), getenv("DB_PASSWORD")); } catch (Throwable $e) { exit(1); }'; do
  i=$((i + 1))
  [ "$i" -ge 60 ] && echo "PostgreSQL did not answer in time." && exit 1
  sleep 2
done

case "${CONTAINER_ROLE:-api}" in
  api)
    # Central schema, then every company database (each company has its own).
    as_app php artisan migrate --force
    as_app php artisan tenants:migrate
    # The RS256 key pair lives on the storage volume so tokens survive restarts.
    as_app php artisan jwt:keys
    as_app php artisan storage:link >/dev/null 2>&1 || true
    ;;
  queue|scheduler)
    # Wait until the api container has migrated the central database.
    until as_app php artisan migrate:status >/dev/null 2>&1; do sleep 3; done
    ;;
esac

as_app php artisan config:cache >/dev/null
as_app php artisan route:cache >/dev/null
as_app php artisan event:cache >/dev/null

if [ "${1:-}" = "php-fpm" ]; then
  exec "$@"
fi
exec su-exec www-data "$@"
