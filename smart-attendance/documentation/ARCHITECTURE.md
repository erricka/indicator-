# Architecture

How KHCOLO Atten is put together. Requirements: [MASTER_PLAN.md](MASTER_PLAN.md).
Status and gaps: [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

## Overview

```mermaid
flowchart LR
    phone["Phone app<br/>React Native · Expo"]
    web["HR web app<br/>React · Vite"]
    nginx["nginx<br/>static web app + /api proxy"]
    api["Laravel API<br/>php-fpm"]
    sched["Scheduler"]
    central[("Central DB<br/>companies, platform owners")]
    t1[("tenant_acme")]
    t2[("tenant_demo")]
    redis[("Redis<br/>cache")]
    expo["Expo push<br/>→ FCM / APNs"]
    nager["National Bank of Cambodia<br/>public holidays"]

    phone -- "HTTPS JSON /api/v1" --> nginx
    web --> nginx
    nginx --> api
    api --> central
    api --> t1
    api --> t2
    api --> redis
    api --> expo
    sched --> api
    api -. "holiday import" .-> nager
```

| Part | Technology | Folder |
|---|---|---|
| API | Laravel 13, PHP 8.3 | [`backend/`](../backend) |
| HR web app (admins, supervisors, staff, platform owner) | React 19, Vite, Tailwind CSS 4, TanStack Query, React Router | [`web/`](../web) |
| Phone app (staff, and HR mode for admins and supervisors) | React Native 0.88, Expo SDK 58, Expo Router | [`mobile/`](../mobile) |
| Databases | PostgreSQL 16: one central database, one per company | migrations in `backend/database/migrations` (central) and `…/migrations/tenant` |
| Cache | Redis 7 | |
| Push | Expo push service (FCM on Android, APNs on iOS) | `backend/app/Notifications` |
| Containers and deployment | Docker, docker compose, nginx | [`infrastructure/`](../infrastructure) |
| Browser demo | The web and phone apps with an in-browser fake API | `web/src/demo`, [`demo/`](../demo) — never deployed to production |

All three clients use the same versioned REST API, `/api/v1`, described in
[API_DESIGN.md](API_DESIGN.md).

## Multi-tenancy

**Model: one PostgreSQL database per company.** The central database (`khcolo_central`)
holds only platform data: companies (`tenants`), platform owners (`super_admins`), their
refresh tokens, and the queue and cache tables. Everything that belongs to a company —
people, structure, schedules, punches, requests, notifications, settings — lives in that
company's own database, `tenant_<code>`.

Why a database per company rather than a `tenant_id` column:

- A missing `where tenant_id = …` can never leak another company's data; queries simply
  cannot see it.
- One company can be backed up, restored to an earlier point, exported or deleted on its own
  (see `infrastructure/deployment/restore.sh`).
- Companies can later be moved to another database server without touching the others.

The cost is one migration run and one backup per company, and many connections across
databases; `tenants:migrate` and `backup.sh` loop over all companies for this reason.

### How a request finds its database

1. Sign-in names the company code (`company`), so `POST /auth/token` looks the company up in
   the central database, checks it is active and not expired, switches to its database and
   checks the password there.
2. The access token it issues carries the company id (`tid`) and code (`tcode`).
3. On every later request `JwtAuthenticator` verifies the token, loads the company (cached
   for 60 seconds), refuses it if it is suspended or expired, and calls
   `TenantManager::initialize()`, which points the `tenant` database connection at that
   company's database. Models in the company database use that connection.
4. Background work for all companies (reminders, leave renewal, migrations) uses
   `TenantManager::runForEach()`, which switches database per company and restores the
   previous one afterwards.

Platform owner tokens (`typ: central`) never select a company database and can only use
`/api/v1/central/*`; company tokens cannot use those routes.

### Creating a company (provisioning)

`TenantProvisioner::create()`:

1. Validates the code (lower-case letters, digits and dashes; used in the database name, so
   never taken raw from input into SQL) and plan limits.
2. Inserts the company with status `provisioning`.
3. `CREATE DATABASE tenant_<code>` (optionally from a template database for speed).
4. Runs the company migrations on it.
5. In one transaction, seeds defaults: settings (weekend days, check-in rules, leave year),
   Morning and Afternoon timetables, a default shift, leave types (annual 18, sick 7,
   special 90, unpaid 30 days), missed-punch types (Normal on site, Forget), a head-office
   unit, and the admin accounts (three by default) with one-time passwords.
6. Sets the status to `active`.

If any step fails, the half-made database is dropped, the company record is deleted, and the
error is returned, so the platform owner can fix the cause and create it again with the same
code. This is covered by a test.

## Authentication and authorisation

- **Token endpoint.** `POST /api/v1/auth/token` with `grant_type=password` (company code,
  employee ID or email, password; platform owners leave the company empty) or
  `grant_type=refresh_token`.
- **Access tokens** are JWTs signed with RS256 (15 minutes by default). The public key is
  published at `/.well-known/jwks.json`, so other services can verify tokens without sharing
  a secret: the basis for single sign-on across the web app, the phone app and future
  services.
- **Refresh tokens** are random secrets (30 days), stored only as SHA-256 hashes in the same
  database as the account. Every refresh issues a new one; presenting an old one again is
  treated as theft and revokes the whole token family. Sign-out revokes the family too.
- **Roles and permissions.** A company account is `admin`, `supervisor` or `staff`; each
  role maps to a fixed permission set in `app/Enums/Role.php` (for example
  `requests.approve`, `checkin.control`, `staff.create`, `settings.manage`). Routes declare
  the permissions they need (`permission:` middleware). Supervisors are also limited to the
  units they head and their sub-units (`User::manages()`, `managedDepartmentIds()`), which
  controllers and report queries apply.
- **Never trust the client.** The server computes the next punch, the session, lateness and
  location distance itself, records the IP it sees, checks GPS freshness, accuracy and mock
  flags, and checks the punch the client expected against the real state.

Details: [SECURITY.md](SECURITY.md).

## Attendance engine

- **Working calendar** (`WorkCalendar`): for a person and a date, decides whether it is a
  working day (company weekend days or the shift's own weekday pattern, public holidays,
  roster overrides for the person or their unit, such as a day off or another shift) and
  which timetables (sessions) apply, **as things stood on that date**: the person's shift and
  unit from their job history, else the unit's default shift from its dated history, else the
  company default; the shift's sessions and pattern from the version in force then. A change
  made today never rewrites how earlier days are counted.
- **Overnight sessions**: a session that ends at or before its start (22:00–06:00) belongs to
  the day it starts. After midnight, check-in stays on that day while its session is open;
  times entered for it (missed punches, admin edits) before its start are the next morning.
- **Punching** (`AttendanceService`): works out the next action (clock in or out of which
  session), checks the session window (opens 60 minutes before by default), verifies the
  place according to the company rule (`gps`, `ip`, `gps_or_ip`, `gps_and_ip`, `qr`) and
  work mode (office, remote, field), stores coordinates, accuracy, IP, site, distance,
  optional selfie, and grades the punch (on time, late, early). Worked time takes off a
  session's unpaid break when the person was there at the session's middle.
- **Classification** (`ReportService`): turns schedules, punches, leave and holidays into a
  status per person per day (present, late, early, incomplete, absent, leave, holiday,
  weekend, day off…) and monthly figures. The dashboard, reports, exports and the phone app
  all use it, so the numbers agree everywhere. Excel files are written by
  `App\Support\XlsxWriter` (no spreadsheet library); PDFs are printed by the browser, which
  shapes Khmer text correctly.
- **Memoising.** `WorkCalendar` remembers holidays, rosters and shifts while it works. Models
  that shape the calendar use `ShapesCalendar`, so any change to them makes every calendar drop
  what it remembered; switching company does too. This keeps long-running workers correct.

## Requests and approvals

Leave, missed punches and overtime share `ApprovalWorkflow`: on submission the approver is
the head of the requester's unit, walking up the unit tree, or an admin if there is none.
The approver is notified; their decision (with an optional reply) notifies the requester.
Approved leave uses the balance; approved missed punches become punches with an audit record;
cancelling or revoking returns the balance. Decisions run in database transactions.

## Audit and history

Three append-only records answer "who changed what, and what was it before":

- **Audit log** (`audit_logs` per company, `platform_audit_logs` centrally). Models that hold
  configuration or people use the `Audited` trait, so every create, update and delete by a
  signed-in person is recorded with the changed fields before and after (`AuditTrail`).
  Actions that are not a single record change (password resets, holiday imports,
  announcements, site assignments, balance adjustments) are recorded explicitly. Only actions
  by a signed-in person are logged: background jobs and company setup add nothing.
- **Leave ledger** (`leave_balance_transactions`). `LeaveLedger` is the only code that changes a
  balance; each change adds a row and updates the totals in one transaction.
- **Job history** (`employment_history`). The User model's events keep it in step with every
  change of unit, position, role, shift or status, with the effective date and reason HR gives.

## Notifications

Laravel notifications are stored in each company's `notifications` table (history, read /
unread) and sent as push messages through the Expo push service to every registered device
of the person, in the person's language (English or Khmer). Push messages are sent right
after the response is returned, so a slow push service never delays the app, with two
retries; failures are logged and expired device tokens are removed. The scheduler checks every five minutes and
reminds people who have not clocked in or out for a session yet, at most once per session.

## Scheduled jobs

| Command | When | What |
|---|---|---|
| `attendance:remind` | every 5 minutes | Reminds people who have not clocked in, or out, for a session yet (including the morning check-out of last night's overnight session). |
| `leave:rollover` | daily 00:10 | Opens the new leave year per person (calendar year or hire anniversary); old years are kept. |
| `holidays:import` | daily 02:30 | For companies with automatic holidays on: adds this year's public holidays if missing, and next year's from November, once per year; tells admins to check the dates. A failed download is retried the next day. |
| `tenants:migrate` | each deploy | Runs company migrations on every company database. |

## Languages

English and Khmer in all three apps. The API translates its messages and notifications
from the `Accept-Language` header or the person's saved language (`backend/lang/km.json`);
the web and phone apps translate their own screens (`web/src/lib/locales/km.ts`,
`mobile/src/lib/locales/km.ts`). Times are stored in UTC and shown in the company's time
zone (Asia/Phnom_Penh by default).

## Folder structure

```
smart-attendance/                project root
├── backend/                     Laravel API
│   ├── app/
│   │   ├── Auth/                JWT issuing and checking
│   │   ├── Console/Commands/    platform:owner, tenants:migrate, leave:rollover, holidays:import, attendance:remind, jwt:keys, demo:seed
│   │   ├── Enums/               Role, Permission, statuses
│   │   ├── Http/Controllers/Api/V1/{Central,Tenant}/
│   │   ├── Models/              company models (tenant connection) and central models
│   │   ├── Notifications/       push + database notifications
│   │   ├── Services/            attendance, calendar, leave, corrections, overtime, reports, approvals
│   │   └── Tenancy/             TenantManager, TenantDatabase, TenantProvisioner
│   ├── database/migrations/     central; tenant/ for company databases
│   ├── lang/km.json             Khmer messages
│   ├── routes/api.php, tenant.php
│   └── tests/Feature/           96 feature tests on real PostgreSQL
├── web/                         HR web app (React)
│   └── src/{pages,platform,components,lib,demo}
├── mobile/                      phone app (Expo)
│   └── src/{app,components,lib,theme}
├── documentation/               this folder
├── infrastructure/
│   ├── docker/                  Dockerfiles, nginx.conf, docker-compose.yml
│   └── deployment/              deployment guide, backup.sh, restore.sh
├── demo/                        builds the in-browser demo
└── README.md
```

## Risks and how they are handled

| Risk | Handling | Still open |
|---|---|---|
| Hundreds of company databases: migrations, backups, connections | Loops per company (`tenants:migrate`, `backup.sh`); company data cached briefly; one connection switched per request. | Connection pooling (PgBouncer) and moving large companies to other servers when growth needs it. |
| Faked location | Mock-location flag, accuracy and freshness limits, geofence on the server, optional selfie, IP and QR alternatives. | A rooted phone can still lie; NFC with signed tags (roadmap) adds a physical proof. |
| IP behind proxies | Only the server-seen address is stored; `TRUSTED_PROXIES` for load balancers; IP is a supplementary check unless the company chooses otherwise. | Mobile data IPs say nothing about location, by design. |
| Changing rules rewrite the past | Punches, statuses and leave are stored; shifts, unit defaults and shift sessions are dated, so earlier days keep their rules. | A session's own times still edit in place (lateness is stored per punch). |
| Push delivery | Queue with retries, invalid tokens removed, in-app history as the source of truth. | Delivery log per message. |
| Holiday data quality | Imported automatically every year, then editable by each company; any day can be switched off; admins are asked to check new dates. | An official source (decision 6). |
| Single database server | Daily per-company backups, tested restores. | Streaming replica for failover. |
