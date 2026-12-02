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
leave eligibility rules, frontend and load tests, per-company database logins…) and the twelve
business decisions still to confirm.

## How it works, in pictures

The screenshots below come from the [browser demo](#try-the-demo-without-a-server) and follow
one story: you, the platform owner, sign a company up; its admin sets it up; staff use the
phone app; requests are approved; HR follows along on the web and on the phone. Steps 1 and 2
use a brand-new company. From step 3 the demo company *Angkor Trading* is shown, because it
already has a month of history; its head office is the **KHCOLO office** in Phnom Penh, taken
from your Google Maps link.

### 1. You sign a company up (platform owner)

Sign in to the web app as **Platform owner**. The Companies page lists every customer, with plan,
seats, status and expiry.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/owner-01-sign-in.jpg" alt="Sign-in: choose Platform owner"></td>
<td width="50%"><img src="documentation/screenshots/owner-02-companies.jpg" alt="Every company, its plan, seats and status"></td>
</tr>
<tr>
<td><sub>Sign-in: choose Platform owner</sub></td>
<td><sub>Every company, its plan, seats and status</sub></td>
</tr>
</table>


Click **New company** and fill in the name, the company code people will type at sign-in,
the time zone, the country (for public holidays) and the plan. When you click **Create company**
the API:

1. adds the company to the central database (`tenants`: name, code, plan, seats, paid-until date);
2. creates a **new PostgreSQL database** just for that company and runs the company migrations in it;
3. seeds sensible defaults: sessions *Morning 08:00–12:00* and *Afternoon 13:00–17:00*
   (lunch 12–1 is the rest between them), a default shift, leave types (Annual 18, Sick 7,
   Special 90, Unpaid 30 days), missed-punch types and a *Head Office* unit;
4. creates **3 admin accounts** (`ADMIN1`–`ADMIN3`) and shows their one-time passwords once.

If any step fails, the half-made database is removed and nothing is left behind, so you can
try again with the same code.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/owner-03-new-company.jpg" alt="New company: details, plan, seats, admin accounts"></td>
<td width="50%"><img src="documentation/screenshots/owner-04-company-created.jpg" alt="Created: its own database and 3 admin accounts with one-time passwords"></td>
</tr>
<tr>
<td><sub>New company: details, plan, seats, admin accounts</sub></td>
<td><sub>Created: its own database and 3 admin accounts with one-time passwords</sub></td>
</tr>
</table>


The company's page lets you change the plan, seats and paid-until date, suspend or re-activate it
(sign-in is blocked while it is suspended or expired) and reset an admin's password. Everything
you do is written to the **platform activity log** at the bottom.

![The company page, with the platform activity log](documentation/screenshots/owner-05-company-activity.jpg)
<sub>The company page, with the platform activity log</sub>

**Monitoring** shows how every company is doing: active employees against their seats, phones
connected, check-ins today, last activity, database size and push notifications delivered or
failed over the last week, with flags for what needs attention (expired or expiring, suspended,
near the seat limit, push failing, no activity for a week). Company setups that failed are listed
with the reason.

![Monitoring: every company's use, size and push delivery, and failed setups](documentation/screenshots/owner-06-monitoring.jpg)
<sub>Monitoring: every company's use, size and push delivery, and failed setups</sub>


### 2. The new company's first sign-in (company admin)

The admin signs in with the company code, `ADMIN1` and the one-time password. A banner asks them
to choose their own password. Nobody is counted absent for days before they started (their hire
date, or the day the account was made). The company already has its *Head Office*, a default
*Standard 08:00–17:00* shift and the default rules: GPS or office Wi-Fi check-in, Saturday and
Sunday off.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/newco-01-first-sign-in.jpg" alt="First sign-in: an empty company, ready to set up"></td>
<td width="50%"><img src="documentation/screenshots/newco-02-structure.jpg" alt="Structure: starts with the Head Office"></td>
</tr>
<tr>
<td><sub>First sign-in: an empty company, ready to set up</sub></td>
<td><sub>Structure: starts with the Head Office</sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/newco-03-working-hours.jpg" alt="Working hours: the default shift and its two sessions"></td>
<td width="50%"><img src="documentation/screenshots/newco-04-settings.jpg" alt="Settings: work week, check-in verification, GPS limit, work modes"></td>
</tr>
<tr>
<td><sub>Working hours: the default shift and its two sessions</sub></td>
<td><sub>Settings: work week, check-in verification, GPS limit, work modes</sub></td>
</tr>
</table>


### 3. Setting the company up (company admin, web)

- **Structure**: branches, departments and teams as a tree. The *head* of each unit approves
  requests from people in it (falling back up the tree, then to admins).
- **Work sites**: a GPS circle (centre and radius), office IP ranges and a printable QR poster
  for the entrance. Paste a **Google Maps link** (from Share → Copy link, short links too) to fill
  in the position.
- **Working hours**: sessions with check-in window, late grace, check-out window and an optional
  **unpaid break**, combined into shifts; set per company, department or person. A shift can
  have **different sessions per weekday** (full days Monday to Friday, Saturday mornings), and a
  session that ends after midnight is a **night session** that counts on the day it starts.
  Changing a shift's hours, a unit's or a person's shift **takes effect on a date**: earlier days
  keep the hours they had. **Roster** handles one-off changes (a day off, an extra working day,
  a different shift).
- **Public holidays**: the year's public holidays (from the Nager.Date service) are added
  **automatically every year** (or with one click), editable, plus company days. A holiday the
  company works on can be **switched off** without deleting it, and stays off when the list is
  imported again. **Weekend days** are a setting.
- **Employees**: create accounts (or let supervisors add staff to their own department); each new
  person gets a temporary password and an **invite QR** for the app. Changing someone's unit,
  position, role, shift or status asks when it takes effect and why, and goes into their
  **job history**.
- **Settings**: how check-in is verified (GPS, office Wi-Fi/IP, both, either, or QR), GPS
  accuracy limit, selfie, allowed work modes (office / remote / field), whether leave renews on
  1 January or on each hire anniversary, leave and missed-punch types, Telegram alerts.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/setup-01-dashboard.jpg" alt="Dashboard: today at a glance, the last two weeks, requests waiting"></td>
<td width="50%"><img src="documentation/screenshots/setup-02-structure.jpg" alt="Structure: branches, departments, teams and their heads"></td>
</tr>
<tr>
<td><sub>Dashboard: today at a glance, the last two weeks, requests waiting</sub></td>
<td><sub>Structure: branches, departments, teams and their heads</sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/setup-03-work-sites.jpg" alt="Work sites: the KHCOLO office geofence (150 m) and a branch"></td>
<td width="50%"><img src="documentation/screenshots/setup-04-google-maps-link.jpg" alt="Paste a Google Maps link to set the position"></td>
</tr>
<tr>
<td><sub>Work sites: the KHCOLO office geofence (150 m) and a branch</sub></td>
<td><sub>Paste a Google Maps link to set the position</sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/setup-05-qr-poster.jpg" alt="The QR poster for the entrance (can be rotated)"></td>
<td width="50%"><img src="documentation/screenshots/setup-06-holidays.jpg" alt="Public holidays: added every year, editable, switch off a day you work"></td>
</tr>
<tr>
<td><sub>The QR poster for the entrance (can be rotated)</sub></td>
<td><sub>Public holidays: added every year, editable, switch off a day you work</sub></td>
</tr>
</table>

![A shift with Saturday mornings: sessions per weekday](documentation/screenshots/setup-09-shift-pattern.jpg)
<sub>A shift with Saturday mornings: sessions per weekday</sub>

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/setup-07-employees.jpg" alt="Employees: role, unit, last sign-in, invite QR"></td>
<td width="50%"><img src="documentation/screenshots/setup-08-job-history.jpg" alt="An employee: job history and every change to their record"></td>
</tr>
<tr>
<td><sub>Employees: role, unit, last sign-in, invite QR</sub></td>
<td><sub>An employee: job history and every change to their record</sub></td>
</tr>
</table>


### 4. A working day (staff, phone)

1. Staff sign in with **company code, employee ID and password**, or scan the invite QR.
2. Home shows one big round **Clock In** button per session (swipe between them). It turns
   orange until the check-in window opens and becomes **Clock Out** with a progress ring once in.
3. Tapping it opens the map: whether you're inside the clock-in area, the distance and walking
   time, and when clock-in opens. The punch is sent with GPS (accuracy, fake-GPS flag, fix age)
   and the server also sees the IP. The server decides; the app only explains.
4. Each punch is graded per session: *on time*, *late* (after the grace period), *left early*,
   or *rest-day work*. Face ID / fingerprint can be required before punching.
5. Reminders are pushed if someone hasn't checked in or out after a session starts or ends.

![Sign-in, home, check-in map inside the KHCOLO office, history](documentation/screenshots/phone-01-staff-day.jpg)
<sub>Sign-in · home with the Clock In button · the check-in map, inside the KHCOLO office · the month at a glance</sub>

### 5. Requests and approvals

| Request | From the app | Approved by | When approved |
| --- | --- | --- | --- |
| Leave (full day, morning, afternoon, or hours) | Leave → + | head of department (or admin) | days are taken from the balance |
| Missed punch (with reason and optional photo) | Fix punch → + | head of department | the punch is added, with an audit entry |
| Overtime | Overtime → + | head of department | counted in reports |

Staff can do all of this **on the web** too (My Attendance → My requests, or a day on the
calendar): ask for leave, fix a missed punch or ask for overtime, see who it goes to, follow
requests and withdraw one that is still pending. They keep their own **phone number and photo**
up to date, on the web and in the app.

![Requesting leave on the web](documentation/screenshots/staff-01-web-leave.jpg)

**Forgot your password?** On the sign-in screen (web and app), people get a six-digit code by
email. If their account has no email, HR gets a notification to reset it for them.

![Forgot password: a code by email](documentation/screenshots/staff-02-forgot-password.jpg)

The approver gets a **push notification** and decides on the phone (Manage → Approvals) or on
the web, with an optional message. The requester gets a push with the answer. Every change to a
leave balance (the yearly days, leave taken or given back, HR adjustments with a reason) is kept
in the balance's **history**; each leave year gets its own balance and old years stay.

![Leave on the phone: balances, a request, the answer, the balance history](documentation/screenshots/phone-02-leave.jpg)
<sub>Leave balances · a new request · the approval arrives · the annual balance's history (2 days taken)</sub>

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/approve-01-waiting.jpg" alt="HR sees the request waiting on the web"></td>
<td width="50%"><img src="documentation/screenshots/approve-02-approve.jpg" alt="Approve, with a message for the employee"></td>
</tr>
<tr>
<td><sub>HR sees the request waiting on the web</sub></td>
<td><sub>Approve, with a message for the employee</sub></td>
</tr>
</table>


### 6. HR on the phone (admins and supervisors)

Admins and supervisors get a **Manage** tab in the same phone app: today's head count (in, late,
on leave, absent, not yet), requests waiting for them, attendance day by day, the employee list
with each person's last 7 days and job history, an **invite QR** to connect a new phone,
password resets, and (admins) announcements to everyone or chosen units. Supervisors only see
the people in the units they head.

![HR on the phone: team today, attendance, an employee, invite QR, approvals](documentation/screenshots/phone-03-hr.jpg)
<sub>Team today · attendance day by day · an employee with job history · invite QR to connect their phone · approvals</sub>

### 7. Reports

The weekly attendance grid, dashboard and monthly report treat **weekends, public holidays,
approved leave, rostered days off and days before someone started as non-working**, never as
absences. Admins see everyone, supervisors their departments (read-only), staff themselves.

- **Monthly summary** per person, and a **daily report** that lists each late arrival, early
  departure, absence, missing punch or leave day, with counts you can click to filter.
- **Filters**: department, site, shift, status (late, left early, absent, missing punch, on
  leave, present), leave type and name or employee ID.
- **Downloads**: **Excel** (.xlsx), CSV, and **Print / Save as PDF** (an A4 landscape layout with
  the company name, period and filters). Khmer names come out correctly in all three.
**Check-in control** lists every punch with how it was verified; corrections need a reason.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/reports-01-attendance.jpg" alt="Attendance: everyone, day by day"></td>
<td width="50%"><img src="documentation/screenshots/reports-02-monthly.jpg" alt="Monthly summary with filters, Excel, CSV and PDF"></td>
</tr>
<tr>
<td><sub>Attendance: everyone, day by day</sub></td>
<td><sub>Monthly summary with filters, Excel, CSV and PDF</sub></td>
</tr>
</table>

![Daily report: the late arrivals of the last two weeks](documentation/screenshots/reports-04-daily.jpg)
<sub>Daily report: the late arrivals of the last two weeks</sub>

![Check-in control: every punch, how it was verified, where](documentation/screenshots/reports-03-check-ins.jpg)
<sub>Check-in control: every punch, how it was verified, where</sub>


### 8. Who changed what (audit log and histories)

Every change by an admin or supervisor (people, structure, schedules, holidays, sites,
settings, leave types, roster, announcements, balance adjustments) is in the company's
**audit log**: who, when, from which address, and each field before and after. Passwords and
secrets never appear in it. Platform owners' actions are in a separate platform log.

<table>
<tr>
<td width="50%"><img src="documentation/screenshots/history-01-audit-log.jpg" alt="Audit log: filter by area, person or date; open an entry for before / after"></td>
<td width="50%"><img src="documentation/screenshots/history-02-leave-balance.jpg" alt="A leave balance's history: nothing can be edited or removed"></td>
</tr>
<tr>
<td><sub>Audit log: filter by area, person or date; open an entry for before / after</sub></td>
<td><sub>A leave balance's history: nothing can be edited or removed</sub></td>
</tr>
</table>


### Languages: English and ខ្មែរ (Khmer)

Both apps have an **EN / ខ្មែរ** switch (web: top bar and sign-in page; phone: sign-in screen and
Profile). The choice is saved to the person's account, and the API answers in the language the
app asks for (`Accept-Language`): error messages, holiday names and the **push notifications each
person receives are written in their own language** (`backend/lang/km.json`). Dates use Khmer
month and day names. Translations live in `web/src/lib/locales/km.ts`,
`mobile/src/lib/locales/km.ts` and `backend/lang/km.json`, keyed by the English text: add a
string by wrapping it in `tr('…')` and adding its Khmer line.

<table>
<tr>
<td width="72%"><img src="documentation/screenshots/khmer-01-web.jpg" alt="The web dashboard in Khmer"></td>
<td width="28%"><img src="documentation/screenshots/khmer-02-phone.jpg" alt="The phone's Manage tab in Khmer"></td>
</tr>
<tr>
<td><sub>The HR web app in Khmer</sub></td>
<td><sub>The phone app in Khmer</sub></td>
</tr>
</table>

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
| Read the audit log | | ✓ | | |
| Check in / out, request leave, missed punch, overtime | | ✓ | ✓ | ✓ |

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

The database user needs the `CREATEDB` privilege (each company gets its own database); to run
the backend tests, also `pg_signal_backend` (see `backend/README.md`).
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
