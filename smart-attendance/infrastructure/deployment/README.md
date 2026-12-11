# Deployment

How to run KHCOLO Atten in production, keep it backed up, and release the phone app.
The Docker files are in [`../docker`](../docker). Everything here was run end to end
on a test server: build, first start, sign-in through the web app, creating a company
(which creates its database), backup, and restoring one company and the whole system.

## What runs

| Service | Image | Job |
|---|---|---|
| `web` | `khcolo-atten/web` (nginx) | Serves the HR web app and forwards `/api`, `/up` and `/.well-known/jwks.json` to the API. The only service with a public port. |
| `api` | `khcolo-atten/api` (php-fpm) | The Laravel API. On start it migrates the central database and **every company database**, and creates the token signing keys if missing. Push messages go out right after each response. |
| `scheduler` | `khcolo-atten/api` | Check-in / check-out reminders (every 5 minutes), the yearly leave renewal (daily at 00:10) and the public holiday import (daily at 02:30; next year's list is added from November). |
| `postgres` | `postgres:16-alpine` | The central database plus one database per company (`tenant_<code>`). |
| `redis` | `redis:7-alpine` | Cache (company lookups, rate limits, reminder de-duplication). |

Persistent volumes: `postgres-data`, `redis-data`, and `backend-storage` (signing keys,
leave attachments, missed-punch photos, selfies and profile photos; nginx serves the profile
photos at `/storage/`). Back up `postgres-data` and
`backend-storage`; Redis holds nothing that cannot be rebuilt.

## Server

- A Linux server with Docker Engine 24+ and the Compose plugin. 2 vCPU and 4 GB RAM
  are plenty for a few thousand employees; add disk for photo uploads.
- A domain name, and HTTPS in front of the `web` service (see below).
- Outbound HTTPS to `exp.host` (Expo push), `date.nager.at` (public holiday import) and
  `maps.app.goo.gl`, `goo.gl`, `www.google.com` (resolving Google Maps links for work sites).
- An email account the server can send from (SMTP, or a service such as Amazon SES, Postmark or
  Resend): "Forgot password" emails its codes from it.

## First deployment

```bash
git clone <your repository> /srv/khcolo && cd /srv/khcolo/infrastructure/docker
```

```bash
cp .env.example .env
```

Edit `.env`: set `APP_URL` to the public https address, `DB_PASSWORD` to a long random
value, and the `MAIL_*` settings to your mail server (with the template's `MAIL_MAILER=log`,
password-reset codes are only written to the log and never reach anyone). Then generate the
application key and paste it into `APP_KEY`:

```bash
docker compose run --rm --no-deps api php artisan key:generate --show
```

Build and start:

```bash
docker compose up -d --build
```

Create the platform owner (super admin) who signs companies up. Leave out `--password`
to have one generated and shown once:

```bash
docker compose exec api su-exec www-data php artisan platform:owner owner@yourcompany.com --name="Your Name"
```

Open the web app, choose **Platform owner**, sign in, and create the first company. Its
database and three admin accounts are created on the spot; give the admins their
company code, employee IDs and passwords.

To try the system with sample data instead (never on a production server with real
companies), run `php artisan demo:seed` the same way. It creates the company `demo`.

## HTTPS

Put a TLS-terminating proxy in front of `web` (port `HTTP_PORT`, 8080 by default): Caddy,
nginx with Let's Encrypt, or your cloud load balancer. Then:

- `APP_URL=https://…` in `.env`.
- `TRUSTED_PROXIES` in `.env` set to the proxy's address range (or `*` if the proxy is the
  only way in). Every punch records the client's IP address, which only works when
  the API trusts the proxy's `X-Forwarded-For`.
- Keep port 8080 closed to the internet.

A minimal Caddyfile:

```
attendance.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## Updating

```bash
cd /srv/khcolo && git pull && cd infrastructure/docker
```

```bash
docker compose up -d --build
```

The `api` container runs pending migrations on start, for the central database and then
for each company in turn (`tenants:migrate`). Take a backup before updates that change the
database (see the release notes / migrations in the diff).

## Backups and recovery

[`backup.sh`](backup.sh) dumps the central database and **every company database**
separately (`pg_dump` custom format) and archives the storage volume (signing keys and
uploads), with a `SHA256SUMS` file. It keeps 14 days by default (`KEEP_DAYS`).

```bash
infrastructure/deployment/backup.sh /srv/backups
```

Run it daily from cron and copy `/srv/backups` off the server (object storage, another
region):

```
30 1 * * * /srv/khcolo/infrastructure/deployment/backup.sh /srv/backups >> /var/log/khcolo-backup.log 2>&1
```

[`restore.sh`](restore.sh) restores a backup folder. Stop the writers first:

```bash
docker compose stop api scheduler web
```

Restore one company only, leaving every other company as it is:

```bash
infrastructure/deployment/restore.sh /srv/backups/20261201T013000Z tenant_acme
```

Or restore everything (all databases, keys and uploads):

```bash
infrastructure/deployment/restore.sh /srv/backups/20261201T013000Z
```

Then `docker compose up -d`. Practise a restore on a spare server every few months.

Because each company has its own database, one company can be restored to an earlier
point without affecting others, and a company that leaves can be exported (its dump) and
removed on its own.

## Monitoring

- `GET /up` (Laravel) and `GET /healthz` (nginx) for uptime checks. Containers have health
  checks too: `docker compose ps`.
- Logs go to stdout: `docker compose logs -f api scheduler`. Push messages the Expo service
  refused after retries are logged as `Expo push failed`.
- A company whose database could not be created never becomes active: provisioning drops
  the half-made database and the company record, and the platform owner sees the error.
- In the web app, the platform owner's **Monitoring** page shows each company's employees
  against seats, phones, check-ins today, last activity, database size, push notifications
  delivered or failed over 7 days, and company setups that failed (with the reason).
- Check that email works after the first deploy: use "Forgot password?" on the sign-in screen
  with an account that has your email address.

## Phone app release (iOS and Android)

The phone app is built with Expo Application Services (EAS). In `smart-attendance/mobile`:

1. Create the project once: `npx eas-cli@latest init` (sets the EAS project id).
2. Set the build variables in EAS (`npx eas-cli@latest env:create`) or in `.env`:
   `EXPO_PUBLIC_API_URL=https://attendance.example.com/api/v1`, `EAS_PROJECT_ID`,
   IOS_BUNDLE_ID, ANDROID_PACKAGE, and the Firebase app configuration files.
3. Configure the Firebase project, APNs and backend credentials as described in the
   [mobile setup](../../mobile/README.md#firebase-cloud-messaging).
4. Build: `npx eas-cli@latest build --platform all --profile production`.
5. Publish: `npx eas-cli@latest submit --platform all`, or share the internal
   `preview` build (an installable APK) with testers first:
   `npx eas-cli@latest build --platform android --profile preview`.

The same app serves staff, supervisors and admins: the Manage tab appears for people
whose role allows it.

## On Render

[`render.yaml`](../../render.yaml) at the repository root is a Render Blueprint: one web
service built from [`../render/Dockerfile`](../render/Dockerfile) (nginx, php-fpm and the
scheduler in one container, on `$PORT`) and a Postgres instance whose user creates the
company databases. Create it from the Render dashboard (New → Blueprint, pick the
repository) and enter the platform owner's email when asked; the owner's password is
generated and shown on the service's Environment page.

- The blueprint uses **free plans**, for trying the system: the service sleeps after 15
  minutes idle, reminders only run while it is awake, uploads are lost on restart, and the
  free database is deleted after 30 days. Sign-ins survive restarts: the token-signing keys
  are kept (encrypted) in the database.
- For real use: web plan `starter` with a 1 GB disk at `/var/www/html/storage`, database plan
  `basic-256mb` (see the comment at the top of `render.yaml`), and the `MAIL_*` variables of
  a real mail server.
- The address is `https://<service>.onrender.com`; add your own domain under the service's
  Settings → Custom Domains. `APP_URL` defaults to Render's address.

## Without Docker

The images are the reference. On a plain server you need PHP 8.3 with `pdo_pgsql`, `pgsql`,
`intl`, `gd`, `zip`, `exif`, `bcmath`, `pcntl`, `opcache` and `redis`; PostgreSQL 16 with a
database user that has `CREATEDB`; Redis; nginx using [`../docker/nginx.conf`](../docker/nginx.conf)
with `fastcgi_pass` pointed at php-fpm and `root` at the built web app; and one long-running
process (systemd or supervisor): `php artisan schedule:work`. After each deploy: `php artisan migrate --force` and
`php artisan tenants:migrate`.

## Environment variables

| Variable | Where | Meaning |
|---|---|---|
| `APP_KEY` | API | Laravel encryption key. Required. |
| `APP_URL` | API | Public https address; also the JWT issuer by default. |
| `APP_ENV`, `APP_DEBUG` | API | `production`, `false` in production. |
| `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | API, postgres | Central database and the user that also creates company databases. |
| `TENANT_DB_PREFIX` | API | Company database names: prefix + company code (default `tenant_`). |
| `JWT_ISSUER` | API | `iss` claim of access tokens. |
| `JWT_ACCESS_TTL` | API | Access token lifetime in seconds (default 900). |
| `JWT_REFRESH_TTL_DAYS` | API | Refresh token lifetime in days (default 30); refresh tokens rotate on every use. |
| `TRUSTED_PROXIES` | API | Proxies allowed to set `X-Forwarded-For`. |
| FCM_PROJECT_ID, GOOGLE_APPLICATION_CREDENTIALS | API, scheduler | Firebase project ID and path to its mounted service account JSON. |
| `EXPO_ACCESS_TOKEN` | API | Optional Expo token for older mobile releases. |
| `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_SCHEME`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | API | Outgoing mail (password-reset codes). `MAIL_MAILER=smtp` in production; `log` only for testing. |
| `HTTP_PORT` | compose | Host port of the `web` service. |
| `VITE_API_BASE` | web build | API base the web app calls (default `/api/v1`, same origin). |
| `EXPO_PUBLIC_API_URL` | phone build | API base the phone app calls. |
