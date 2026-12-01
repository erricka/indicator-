# KHCOLO Atten — multi-company attendance SaaS

Three apps on one API:

| Folder | What | Who uses it |
| --- | --- | --- |
| [`backend/`](backend) | Laravel 13 API, PostgreSQL, Redis, JWT (OAuth2 password + refresh) | everything below |
| [`web/`](web) | React + Vite HR-admin web app (Sage HR style) and the platform-owner portal | platform owner, company admins, supervisors, staff |
| [`mobile/`](mobile) | Expo / React Native phone app (Employee Attendance Tracker style), with an HR mode | every employee; admins and supervisors on the go |
| [`documentation/`](documentation) | Master plan, architecture, database, API, security, development progress | everyone working on the project |
| [`infrastructure/`](infrastructure) | Docker images, docker compose stack, deployment guide, backup and restore | whoever runs the servers |

```
smart-attendance/
├── backend/            Laravel API
├── web/                React HR web app
├── mobile/             React Native (Expo) phone app
├── documentation/
│   ├── MASTER_PLAN.md          requirements baseline
│   ├── ARCHITECTURE.md
│   ├── DATABASE_DESIGN.md
│   ├── API_DESIGN.md
│   ├── SECURITY.md
│   └── DEVELOPMENT_PROGRESS.md status against the plan, open decisions, roadmap
├── infrastructure/
│   ├── docker/                 Dockerfiles, nginx, docker-compose.yml
│   └── deployment/             production guide, backup.sh, restore.sh
├── demo/               builds the in-browser demo
└── README.md
```

**Where things stand:** [documentation/DEVELOPMENT_PROGRESS.md](documentation/DEVELOPMENT_PROGRESS.md)
checks every section of the master plan against the code, lists what is still missing (NFC,
overnight shifts, effective-dated schedules, leave ledger, general audit log, Excel / PDF
exports…) and the twelve business decisions still to confirm.

## How it works

### 1. Selling to a company (platform owner)

The platform owner signs in to the web app as **Platform owner** and clicks **New company**.
The API then:

1. creates a row in the central database (`tenants`: name, code, plan, seats, paid-until date);
2. creates a **new PostgreSQL database** just for that company and runs the company migrations in it;
3. seeds sensible defaults — sessions *Morning 08:00–12:00* and *Afternoon 13:00–17:00*
   (lunch 12–1 is the rest between them), a default shift, leave types (Annual 18, Sick 7,
   Special 90, Unpaid 30 days), missed-punch types (Normal/on site, Forgot, Device problem)
   and a *Head Office* unit;
4. creates **3 admin accounts** (`ADMIN1`–`ADMIN3`) and shows their one-time passwords.

The owner can later edit the plan, extend the paid-until date, suspend/reactivate the company
(sign-in is blocked while suspended or expired) and reset an admin's password.

### 2. Setting the company up (company admin, web)

- **Structure** — branches, departments and teams as a tree. The *head* of each unit approves
  requests from people in it (falling back up the tree, then to admins).
- **Employees** — create accounts (or let supervisors add staff to their own department);
  each new person gets a temporary password and an **invite QR** for the app.
- **Work sites** — GPS geofence (centre + radius), office IP ranges and a printable QR poster.
- **Working hours** — sessions with check-in window, late grace and check-out window,
  combined into shifts; set per company, department or person.
- **Roster** — one-off changes: a day off, an extra working day, a different shift.
- **Public holidays** — one-click import of the public holiday list for the year (KH and
  other countries, from the Nager.Date service), editable, plus company days. **Weekend days** are a setting.
- **Settings** — how check-in is verified (GPS, office Wi-Fi/IP, both, either, or QR),
  GPS accuracy limit, selfie, allowed work modes (office / remote / field), whether leave
  renews on 1 January or on each hire anniversary, leave and missed-punch types, Telegram alerts.

### 3. A working day (staff, mobile)

1. Staff sign in with **company code + employee ID + password** (or scan the invite QR).
2. Home shows one big round **Clock In** button per session (swipe between them). It turns
   orange until the check-in window opens and becomes **Clock Out** with a progress ring once in.
3. Tapping it opens the map: whether you're inside the clock-in area, distance and walking
   time, time until clock-in. The punch is sent with GPS (accuracy, fake-GPS flag, fix age),
   and the server also sees the IP. The server decides; the app only explains.
4. Each punch is graded per session: *on time*, *late* (after the grace period),
   *left early*, or *rest-day work*. Face ID / fingerprint can be required before punching.
5. Reminders are pushed if someone hasn't checked in or out 5 minutes after a session.

### 4. Requests and approvals

| Request | From the app | Approved by | When approved |
| --- | --- | --- | --- |
| Leave (full day, morning, afternoon, or hours) | Leave → + | head of department (or admin) | days are taken from the balance |
| Missed punch (with reason and optional photo) | Fix punch → + | head of department | the punch is added, with an audit entry |
| Overtime | Overtime → + | head of department | counted in reports |

The approver gets a **push notification**, decides on the phone (My Team) or on the web,
and the requester gets a push with the answer and note. Leave balances are kept per year:
each year (or anniversary) a new balance row is created and old years stay in the database.

### 5. Reports

The weekly attendance grid, dashboard and monthly report treat **weekends, public holidays,
approved leave and rostered days off as non-working** — never as absences. Admins see everyone,
supervisors their departments (read-only), staff themselves. CSV exports (summary and daily
timesheet) open correctly in Excel, including Khmer names.

### Languages: English and ខ្មែរ (Khmer)

Both apps have an **EN / ខ្មែរ** switch (web: top bar and sign-in page; phone: sign-in screen and
Profile). The choice is saved to the person's account, and the API answers in the language the
app asks for (`Accept-Language`): error messages, holiday names and the **push notifications each
person receives are written in their own language** (`backend/lang/km.json`). Dates use Khmer
month and day names. Translations live in `web/src/lib/locales/km.ts`,
`mobile/src/lib/locales/km.ts` and `backend/lang/km.json`, keyed by the English text — add a
string by wrapping it in `tr('…')` and adding its Khmer line.

### Roles

| | Platform owner | Admin | Supervisor | Staff |
| --- | :-: | :-: | :-: | :-: |
| Create / edit / suspend companies, reset admin passwords | ✓ | | | |
| Company settings, structure, sites, working hours, holidays | | ✓ | | |
| Add staff | | ✓ | own departments | |
| Manage leave types and balances | | ✓ | | |
| Edit check-ins (with reason + audit log), roster | | ✓ | own departments | |
| Approve leave / missed punch / overtime | | ✓ | own departments | |
| Reports | | everyone | own departments | self |
| Check in / out, request leave, missed punch, overtime | | ✓ | ✓ | ✓ |

### HR on the phone

Admins and supervisors get a **Manage** tab in the same phone app: today's head count (in,
late, on leave, absent, not yet), requests waiting for them, attendance day by day,
the employee list with each person's last 7 days, an invite QR to connect a new phone,
password resets, and (admins) announcements to everyone or chosen units.

## Try the demo without a server

`demo/build.sh` builds a self-contained demo into `demo/dist`: a landing page with the
phone app (as staff or as HR) and the HR-admin web app side by side, both talking to an
in-browser copy of the API (`web/src/demo/`) with a generated company and a month of history
ending today. On a phone-sized screen the phone app fills the page. Serve the folder from any
static host or sub-folder:

```bash
./demo/build.sh
```

```bash
npx serve demo/dist
```

## Run with Docker

The whole stack (API, scheduler, PostgreSQL, Redis, web app behind nginx) on one machine:

```bash
cd infrastructure/docker && cp .env.example .env
```

Fill in `APP_KEY` and `DB_PASSWORD` in `.env` (instructions inside), then:

```bash
docker compose up -d --build
```

```bash
docker compose exec api su-exec www-data php artisan platform:owner you@example.com
```

Open http://localhost:8080. Production setup, HTTPS, backups and the phone app release:
[infrastructure/deployment/README.md](infrastructure/deployment/README.md).

## Run everything locally

Requirements: PHP 8.3+, Composer, PostgreSQL 14+, Redis, Node 20+.

```bash
cd backend && cp .env.example .env && composer install
```

```bash
php artisan key:generate && php artisan jwt:keys && php artisan migrate
```

```bash
php artisan demo:seed
```

```bash
php artisan serve
```

The database user needs the `CREATEDB` privilege (each company gets its own database).
Then, in two more terminals:

```bash
cd web && npm install && npm run dev
```

```bash
cd mobile && npm install && npx expo start
```

Demo sign-ins (password `demo1234`):

| Who | Where | Company | ID / email |
| --- | --- | --- | --- |
| Platform owner | web → *Platform owner* | — | `owner@khcolo.app` |
| Company admin | web | `demo` | `ADMIN1` |
| Supervisor (Operations head) | web or app | `demo` | `KH-0242` |
| Staff | app | `demo` | `KH-0241` |

## Production notes

The full guide is [infrastructure/deployment/README.md](infrastructure/deployment/README.md). In short:

- Create the first platform owner with `php artisan platform:owner <email>`.
- Run `php artisan schedule:work` (or cron `schedule:run`) for leave renewal and check-in
  reminders. Push messages are sent right after each response; no queue worker is needed.
- Set `TRUSTED_PROXIES` only to your load balancer, or IP-based check-in can be spoofed.
- Set `EXPO_ACCESS_TOKEN` (optional) and `EAS_PROJECT_ID` for push notifications;
  Google Maps keys for the native maps (see `mobile/README.md`).
- `php artisan tenants:migrate` runs new company migrations against every company database.
- Back up the central and every company database daily: `infrastructure/deployment/backup.sh`.
