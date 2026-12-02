# KHCOLO Atten — API (Laravel 13)

Multi-company attendance API: a **central** PostgreSQL database for companies and the platform
owner, and **one database per company** for everything else. See the
[project README](../README.md) for how the whole system works.

## Setup

```bash
cp .env.example .env && composer install
```

```bash
php artisan key:generate && php artisan jwt:keys && php artisan migrate
```

```bash
php artisan demo:seed
```

The database user needs `CREATEDB`. Set `TENANT_DB_TEMPLATE` to a migrated template database
to make sign-ups near-instant. To run the tests, also grant it `pg_signal_backend`
(`GRANT pg_signal_backend TO khcolo;`): each test drops its company databases with `FORCE`,
which must be able to end PostgreSQL's own background connections to them.

## Useful commands

| Command | What it does |
| --- | --- |
| `php artisan demo:seed [--fresh]` | Platform owner + demo company with a month of data |
| `php artisan tenants:migrate` | Run company migrations on every company database |
| `php artisan leave:rollover` | Create the new leave-year balances (scheduled daily) |
| `php artisan attendance:remind` | Push “you haven't clocked in/out” reminders (scheduled every 5 min) |
| `php artisan jwt:keys` | Generate the RS256 key pair for access tokens |

## API overview (`/api/v1`)

- `POST auth/token` — OAuth2 `password` (company + employee ID/email + password, or owner email)
  and `refresh_token` grants; rotating refresh tokens with reuse detection. JWKS at
  `/.well-known/jwks.json`.
- `central/tenants…` — platform owner: create (new database + admins), update, suspend,
  activate, reset admin password.
- Company: `attendance/today|punch|history`, `calendar`, `leave/…`, `corrections/…`,
  `overtime/…`, `notifications`, `devices`, `team`, `dashboard`, `reports/monthly|grid|export`,
  `employees`, `departments`, `timetables`, `shifts`, `holidays`, `roster`, `locations`,
  `punches` (check-in control + audits), `settings`.

`php artisan route:list --path=api` lists everything.

## Tests

```bash
php artisan test --compact
```

Tests use `khcolo_central_test` and per-test company databases cloned from a template.
