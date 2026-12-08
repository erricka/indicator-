#!/bin/sh
# Starts one role of the API image: api (php-fpm), queue or scheduler.
# The api role also prepares the databases and keys, so start it first.
set -eu
cd /var/www/html

# Hosts that name things their own way (Render): the public address comes from
# RENDER_EXTERNAL_URL, and a generated 32-byte base64 key gets Laravel's prefix.
if [ -z "${APP_URL:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export APP_URL="$RENDER_EXTERNAL_URL"
fi
case "${APP_KEY:-}" in
  ""|base64:*) ;;
  *) if [ "${#APP_KEY}" -eq 44 ]; then export APP_KEY="base64:${APP_KEY}"; fi ;;
esac

: "${APP_KEY:?APP_KEY is not set. Generate one with: docker compose run --rm --no-deps api php artisan key:generate --show}"

# Everything except the php-fpm master runs as www-data, so files it writes
# (logs, caches, keys, uploads) stay readable by the workers.
as_app() { su-exec www-data "$@"; }
# A freshly mounted (empty) storage disk needs Laravel's folders.
mkdir -p storage/jwt storage/app/public storage/app/private storage/framework/cache storage/framework/views storage/logs
chown -R www-data:www-data storage bootstrap/cache
# Nginx runs as a separate user and needs to traverse to the public uploads.
chmod 0711 storage storage/app
chmod 0755 storage/app/public
# Push notifications: the Firebase service account key, given either as the
# FIREBASE_SERVICE_ACCOUNT_JSON variable or as a file mounted for root only (e.g. a
# Render secret file), is put where the app user can read it, and nobody else.
# A path that names no file (a typo, or a secret file saved under another name) falls
# back to the Render secret file of the same name, then to any key in /etc/secrets.
if [ -n "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] && [ ! -f "$GOOGLE_APPLICATION_CREDENTIALS" ]; then
  echo "Firebase key not found at $GOOGLE_APPLICATION_CREDENTIALS; looking in /etc/secrets."
  if [ -f "/etc/secrets/$(basename "$GOOGLE_APPLICATION_CREDENTIALS")" ]; then
    GOOGLE_APPLICATION_CREDENTIALS="/etc/secrets/$(basename "$GOOGLE_APPLICATION_CREDENTIALS")"
  else
    unset GOOGLE_APPLICATION_CREDENTIALS
  fi
fi
if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] && [ -f /etc/secrets/firebase-service-account.json ]; then
  export GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase-service-account.json
fi
if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] && [ -d /etc/secrets ]; then
  for f in /etc/secrets/*.json; do
    if [ -f "$f" ] && grep -q '"client_email"' "$f" && grep -q '"private_key"' "$f"; then
      export GOOGLE_APPLICATION_CREDENTIALS="$f"
      break
    fi
  done
fi
if [ -n "${FIREBASE_SERVICE_ACCOUNT_JSON:-}" ]; then
  (umask 077 && printf '%s' "$FIREBASE_SERVICE_ACCOUNT_JSON" > storage/app/private/firebase-service-account.json)
  chown www-data:www-data storage/app/private/firebase-service-account.json
  export GOOGLE_APPLICATION_CREDENTIALS="$PWD/storage/app/private/firebase-service-account.json"
  unset FIREBASE_SERVICE_ACCOUNT_JSON
elif [ -n "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] && [ -f "$GOOGLE_APPLICATION_CREDENTIALS" ] && ! su-exec www-data test -r "$GOOGLE_APPLICATION_CREDENTIALS"; then
  (umask 077 && cp "$GOOGLE_APPLICATION_CREDENTIALS" storage/app/private/firebase-service-account.json)
  chown www-data:www-data storage/app/private/firebase-service-account.json
  export GOOGLE_APPLICATION_CREDENTIALS="$PWD/storage/app/private/firebase-service-account.json"
fi
# The Firebase project is named in the key itself, so FCM_PROJECT_ID is optional.
if [ -z "${FCM_PROJECT_ID:-}" ] && [ -n "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] && [ -r "$GOOGLE_APPLICATION_CREDENTIALS" ]; then
  FCM_PROJECT_ID=$(php -r '$k = json_decode((string) file_get_contents($argv[1]), true); echo is_array($k) ? ($k["project_id"] ?? "") : "";' "$GOOGLE_APPLICATION_CREDENTIALS")
  [ -n "$FCM_PROJECT_ID" ] && export FCM_PROJECT_ID
fi
if [ -n "${GOOGLE_APPLICATION_CREDENTIALS:-}" ] || [ -n "${FIREBASE_SERVICE_ACCOUNT_JSON:-}" ]; then
  echo "Push notifications: Firebase key at ${GOOGLE_APPLICATION_CREDENTIALS:-(variable)}."
else
  echo "Push notifications: no Firebase key found (set FIREBASE_SERVICE_ACCOUNT_JSON or add the secret file firebase-service-account.json)."
fi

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
    # Each company gets its own database, so the database user must be allowed to create one.
    if php -r '$p = new PDO("pgsql:host=".getenv("DB_HOST").";port=".(getenv("DB_PORT") ?: 5432).";dbname=".getenv("DB_DATABASE"), getenv("DB_USERNAME"), getenv("DB_PASSWORD")); exit($p->query("select rolcreatedb or rolsuper from pg_roles where rolname = current_user")->fetchColumn() ? 0 : 1);'; then
      echo "Database user ${DB_USERNAME:-} can create company databases."
    else
      echo "WARNING: database user ${DB_USERNAME:-} cannot create databases, so new companies cannot be set up. As an administrator, run: ALTER ROLE \"${DB_USERNAME:-}\" CREATEDB;"
    fi
    # The RS256 key pair: on the storage volume, with an encrypted copy in the
    # central database that brings it back on hosts without a persistent disk.
    as_app php artisan jwt:keys
    # Optional: create the platform owner on first start (never resets its password).
    if [ -n "${PLATFORM_OWNER_EMAIL:-}" ] && [ -n "${PLATFORM_OWNER_PASSWORD:-}" ]; then
      as_app php artisan platform:owner "$PLATFORM_OWNER_EMAIL" --name="${PLATFORM_OWNER_NAME:-Platform Owner}" --password="$PLATFORM_OWNER_PASSWORD" --if-missing
    fi
    # Optional, for test servers: a demo company with staff and data to try the apps
    # with (its sign-ins use the shared demo password, so never on a real server).
    if [ -n "${DEMO_COMPANY:-}" ]; then
      as_app php artisan demo:seed --code="$DEMO_COMPANY" --if-missing --without-owner || echo "WARNING: the demo company could not be created."
    fi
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

case "${1:-}" in
  # php-fpm and the one-container server start as root and drop privileges themselves.
  php-fpm|khcolo-serve) exec "$@" ;;
esac
exec su-exec www-data "$@"
