# API design

One REST API for the web app, the phone app and any future client. Base path
**`/api/v1`**, JSON in and out. Files are uploaded straight to object storage with a signed link from
`POST /uploads` and then referenced by key; see [MOBILE_UPLOAD_API.md](MOBILE_UPLOAD_API.md).
(Older clients may still send files as `multipart/form-data`.) The route files are
`backend/routes/api.php` (sign-in and platform) and `backend/routes/tenant.php` (everything
inside a company); `php artisan route:list --path=api` prints the live list.

## Conventions

| Topic | Rule |
|---|---|
| Versioning | In the path (`/api/v1`). Breaking changes go to `/api/v2`; additive changes stay in v1. |
| Authentication | `Authorization: Bearer <access token>` on every call except `POST /auth/token`. |
| Company | Comes from the token, never from the URL or body. A token for company A cannot reach company B. |
| Language | `Accept-Language: km` or `en` translates messages and notifications. Without it, the account's saved language is used. Field validation messages are English for now. |
| Dates and times | Dates `YYYY-MM-DD`, times `HH:MM`, timestamps ISO 8601 in UTC. Clock times shown to people are in the company time zone, which `GET /me` returns. |
| Lists | `{ "data": [...], "meta": { "total", "current_page", "last_page" } }` with `page` and `per_page` where lists are paged (up to 100 per page; 200 for employees). |
| Single items | `{ "data": { ... } }` |
| Rate limits | Sign-in: 10 per minute per address and ID, 60 per minute per address. Everything else: 240 per minute per account. Over the limit: `429`. |

### Errors

```json
{ "error": "OUTSIDE_AREA", "message": "You are 270 m outside Main Office. Move closer to clock in." }
```

Business errors carry a stable `error` code for the app to act on and a translated
`message` to show. Validation errors are Laravel's standard shape:

```json
{ "message": "The reason field is required.", "errors": { "reason": ["The reason field is required."] } }
```

| Status | Meaning |
|---|---|
| 401 | Missing, expired or revoked token; suspended or expired company. Refresh once, then sign in again. |
| 403 | Signed in but not allowed (permission or department scope). |
| 404 | Not found, or not visible to this person. |
| 409 | State conflict: `NOT_OPEN_YET`, `STATE_CHANGED` (attendance changed on another device), `ALREADY_PUNCHED`, `NOT_PENDING`. |
| 422 | Validation or a business rule. Check-in: `OUTSIDE_AREA`, `LOW_ACCURACY`, `MOCK_LOCATION`, `STALE_LOCATION`, `LOCATION_REQUIRED`, `NO_ALLOWED_AREA`, `IP_NOT_ALLOWED`, `QR_REQUIRED`, `QR_INVALID`, `SELFIE_REQUIRED`, `MODE_NOT_ALLOWED`, `NOTHING_TO_PUNCH`. Requests: `INSUFFICIENT_LEAVE`, `OVERLAPPING_LEAVE`, `NO_WORKING_DAYS`, `ATTACHMENT_REQUIRED`, `DUPLICATE_REQUEST`, `TOO_OLD`, `INVALID_SESSION`. Setup: `EMPLOYEE_LIMIT`, `ADMIN_LIMIT`, `INVALID_PARENT`, `NOT_EMPTY`, `IMPORT_FAILED`, `EFFECTIVE_DATE_IN_FUTURE`, `EFFECTIVE_DATE_TOO_EARLY`, `NOT_A_MAP_LINK`, `NO_COORDINATES`. The full list: `grep -rho "ApiException('[A-Z_]*'" backend/app`. |
| 429 | Too many requests. |

## Authentication

### `POST /auth/token`

Sign in (company account):

```json
{ "grant_type": "password", "company": "demo", "username": "KH-0241", "password": "…", "client": "mobile" }
```

Platform owner: leave out `company` and use the email as `username`.

Refresh:

```json
{ "grant_type": "refresh_token", "refresh_token": "…" }
```

Response:

```json
{
  "access_token": "eyJ…", "token_type": "Bearer", "expires_in": 900,
  "refresh_token": "tenant.…",
  "user": { "id": 4, "employee_code": "KH-0241", "name": "Sokha Kim", "role": "staff", "permissions": ["attendance.self", "reports.self"], "language": "km", "must_change_password": false, "…": "…" },
  "tenant": { "id": "…", "name": "Angkor Trading Co., Ltd.", "code": "demo", "timezone": "Asia/Phnom_Penh", "…": "…" }
}
```

The refresh token changes on every refresh; keep only the newest. Using an old one signs the
person out everywhere. Wrong credentials give `401 invalid_grant` without saying which part
was wrong.

Access token claims: `sub` (account id), `typ` (`tenant` or `central`), `tid` and `tcode`
(company), `role`, `name`, `iss`, `iat`, `exp`. RS256; public keys at
`GET /.well-known/jwks.json`.

### Account

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/logout` | any | Revoke the refresh token family. |
| POST | `/auth/password/forgot` | public | `company`, `username` (employee ID or email). Emails a six-digit code to the address on the account, or, with no email, asks the admins and the person's unit head to reset it. Always the same answer, so accounts cannot be discovered. Rate limited. |
| POST | `/auth/password/reset` | public | `company`, `username`, `code`, `password`, `password_confirmation`. The code lasts 15 minutes, allows five tries and works once; success signs the person out everywhere. Wrong or expired code: 422 `INVALID_CODE`. |
| GET | `/me` | any | Account, permissions and company (or platform owner). |
| PATCH | `/me` | any | Change language (`en`, `km`) and phone number. Name, email and position are changed by HR. |
| POST · DELETE | `/me/photo` | any | Set (`photo_key` from an `avatar` upload, or the `photo` file: jpg, png or webp, 8 MB) or remove one's profile photo. It is cropped square, resized to 512 px and re-encoded as JPEG, dropping camera metadata such as GPS. |
| POST | `/me/password` | any | Change own password (`current_password`, `password`). |

## Platform (platform owner only)

| Method | Path | Purpose |
|---|---|---|
| GET | `/central/tenants` | List companies, with search and status filter. |
| POST | `/central/tenants` | Create a company: `name`, `code`, optional `timezone`, `contact_*`, `plan`, `max_employees`, `max_admins`, `expires_at`, `admins[]`. Creates its database; returns the admin accounts with one-time passwords. |
| GET | `/central/tenants/{id}` | Company detail with employee counts and admins. |
| PATCH | `/central/tenants/{id}` | Edit name, contact, plan, limits, expiry, time zone. |
| POST | `/central/tenants/{id}/suspend` · `/activate` | Stop or restore all sign-ins and tokens of the company. |
| POST | `/central/tenants/{id}/reset-admin-password` | New one-time password for a company admin. |
| GET | `/central/audit-log?tenant_id=&action=&from=&to=` | What platform owners did, newest first (paged). |
| GET | `/central/monitoring?fresh=1` | Per company: active employees and seats, admins, phones, check-ins today, last activity, database size, push sent / failed / gone over 7 days; totals; the last failed company setups. Cached two minutes unless `fresh`. |

## Inside a company

"Who" is the permission the route requires (any one of those listed). Without a permission,
any signed-in person of the company may call it, and the controller limits it to their own
records, or to their departments for supervisors.

### File uploads

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/uploads` | any | A signed link to PUT one file straight to storage: `purpose` (`selfie`, `leave_attachment`, `correction_attachment`, `avatar`), `content_type`, `size`. Returns `key`, `url`, `method`, `headers`, `expires_at`, `max_bytes`. The key then goes in the request. Errors: `UNSUPPORTED_FILE`, `FILE_TOO_LARGE`, later `UPLOAD_NOT_FOUND`. Full guide: [MOBILE_UPLOAD_API.md](MOBILE_UPLOAD_API.md). |

### Attendance

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/attendance/today` | any | Today's sessions, punches, next action and its window, rules, allowed sites, server time. |
| POST | `/attendance/punch` | any | Clock in or out. Body: `latitude`, `longitude`, `accuracy`, `mocked`, `timestamp` (GPS), `mode` (`office`, `remote`, `field`), `qr`, `expected_type` and `expected_timetable_id` (what the app shows), `device`, `note`, optional `selfie_key` (a `selfie` upload; older apps send a `selfie` file). The server decides the type and session, verifies the place and records the IP it sees. |
| GET | `/attendance/history?month=YYYY-MM` | any | Own days with status, punches, worked minutes, and the month summary. |
| GET | `/calendar?month=YYYY-MM` | any | Working days, holidays and shift sessions for the month. |

### Leave

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/leave/types` | any | Leave types. |
| POST · PATCH | `/leave/types`, `/leave/types/{id}` | `leave.manage` | Create or edit a type (entitlement, paid, attachment, `min_service_months`, active). Applying before the service period is complete: 422 `NOT_ELIGIBLE`. |
| GET | `/leave/balances` | any | Own balances for the current leave year (`?user_id=` for HR). |
| PATCH | `/leave/balances/{id}` | `leave.manage` | Adjust a person's entitlement: `entitled_days` and a `reason` (required; kept in the ledger and the audit log). |
| GET | `/leave/balances/{id}/history` | owner, their managers, `leave.manage` | Every change to the balance, oldest first: `kind`, `days` (+/−), `remaining_after`, `reason`, `actor`, `request`. |
| GET | `/leave/approver` | any | Who will approve my requests. |
| GET | `/leave/requests?scope=mine\|approvals\|team&status=` | any | Own requests, requests waiting for me, or my team's. |
| POST | `/leave/requests` | any | Apply: `leave_type_id`, `start_date`, `end_date`, `part` (`full`, `am`, `pm`, `time`), `start_time`, `end_time`, `reason`, optional `attachment_key` (a `leave_attachment` upload) or `attachment` file. |
| POST | `/leave/requests/{id}/approve` · `/reject` | `requests.approve` | Decide, with optional `note`. Only the requester's managers or an admin. |
| POST | `/leave/requests/{id}/cancel` | requester, admin | Cancel pending, or (admin) revoke approved; the balance is returned. |
| GET | `/leave/requests/{id}/attachment` | requester, approver | Download the attachment; `?link=1` gives a 10-minute signed link instead. |

### Missed punches and overtime

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/corrections/types` | any | Missed-punch types. |
| POST · PATCH | `/corrections/types`, `/corrections/types/{id}` | `leave.manage` | Manage types. |
| GET · POST | `/corrections` | any | List (`scope` as for leave) or submit: `work_date`, `timetable_id`, `punch_type`, `requested_time`, `correction_type_id`, `reason`, optional `photo_key` (a `correction_attachment` upload) or `photo` file. |
| POST | `/corrections/{id}/approve` · `/reject` · `/cancel` | as for leave | Approval creates the punch and an audit record. |
| GET | `/corrections/{id}/attachment` | requester, approver | Photo. |
| GET · POST | `/overtime` | any | List or submit: `work_date`, `start_time`, `end_time`, `reason`. |
| POST | `/overtime/{id}/approve` · `/reject` · `/cancel` | as for leave | |

### Team, people and attendance records

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/team` | `requests.approve` | People in my units with today's status, and pending counts. |
| GET | `/dashboard?date=` | `staff.create`, `staff.manage`, `checkin.control`, `reports.department` | Totals for the day (attended, late, leave, absent, not yet…) with who is in and who is away. |
| GET | `/employees?search=&department_id=&role=&status=` | same as dashboard | People I may see. |
| GET | `/employees/{id}` | same | One person, with assigned sites. |
| GET | `/employees/{id}/invite` | same | QR payload that fills in the phone app's sign-in. |
| GET | `/employees/{id}/history` | same | Job history, newest first: unit, position, role, shift, status, `effective_from` / `effective_to`, `reason`, `changed_by`. |
| POST | `/employees` | `staff.create`, `staff.manage` | Add a person (supervisors: into their own units). Returns a one-time password. |
| PATCH | `/employees/{id}` | `staff.manage`, `checkin.control` | Edit, move to another unit, deactivate. A change of unit, position, role, shift or status may say `effective_from` (today or earlier, not before the current period) and `change_reason`; it starts a new job-history period. |
| POST | `/employees/{id}/reset-password` | `staff.create`, `staff.manage` | New temporary password; signs the person out everywhere. |
| POST · DELETE | `/employees/{id}/photo` | `staff.manage`, or `staff.create` for people one manages | Set or remove someone's profile photo. |
| GET · POST | `/punches?from=&to=` | `checkin.control`, `corrections.edit` | Punch list; add a punch for someone (reason required). |
| PATCH · DELETE | `/punches/{id}` | same | Edit or remove a punch (reason required, audited). |
| GET | `/punches/audits` | same | Audit trail of manual changes and corrections. |
| GET | `/punches/{id}/selfie` | owner, managers | Selfie photo. |
| GET · POST · DELETE | `/roster`, `/roster/{id}` | `checkin.control`, `corrections.edit` | Date-ranged overrides: day off or another shift, for a person or a unit. |

### Reports

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/reports/monthly?month=` | any (scoped) | Per person: scheduled and present days, absences, late and early counts and minutes, missing punches, leave by type, worked and overtime minutes, attendance rate. Staff see themselves, supervisors their units, admins everyone. |
| GET | `/reports/grid?from=&to=` | any (scoped) | Person × day statuses (up to two months). |
| GET | `/reports/daily?from=&to=&page=&per_page=` | any (scoped) | One row per person per working day (or per day matching `status`): status, punches, late, early and missing counts and minutes, leave, worked minutes. Paged (100 by default, 500 at most); `totals` gives the number of late, early, absent, missing and leave days and working days in the whole range, whatever `status` is. Up to two months. |
| GET | `/reports/export?type=monthly\|daily&format=csv\|xlsx&month=` (or `from=&to=` for daily) | any (scoped) | Download. CSV: UTF-8 with BOM for Excel, cells that start like formulas escaped. Excel: one sheet, bold frozen header, numbers as numbers, text as plain strings (never formulas). Named `{company}-attendance-{type}-{period}.{ext}`. |

All of them accept `department_id`, `location_id`, `shift_id` (own shift, else the unit's default, else the company default), `user_id` and `search`. `monthly`, `daily` and `export` also accept `status` (comma-separated: `late`, `early`, `absent`, `missing`, `leave`, `present`, `rest_day_work`; an unknown value is a 422) and `leave_type_id`.

### Company setup

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/departments`, `/timetables`, `/shifts`, `/holidays?year=` | any | Reference data. |
| POST · PUT/PATCH · DELETE | `/departments`, `/timetables`, `/shifts`, `/holidays` (`/{id}`) | `settings.manage` | Manage the structure, working periods, shifts and holidays. Timetables: an `end_time` at or before `start_time` is an overnight session; `break_minutes` is an unpaid break. Shifts: `weekdays` sets sessions per weekday (`{"1": [ids], …, "6": [ids]}`, 0 = Sunday; a day left out is a rest day); changing `timetable_ids` or `weekdays` takes `effective_from` (default today) and `change_reason`, earlier days keep the old set-up; the list returns `versions` with an `upcoming` flag. Departments: a new `default_shift_id` takes `effective_from` the same way. |
| POST | `/holidays/import` | `settings.manage` | Import a year's public holidays (`year`). Dates the company already has a holiday on are left alone (renamed or switched off); returns `imported` (the number added). |
| PATCH | `/holidays/{id}` with `active` | `settings.manage` | Switch a holiday off (an ordinary working day) or back on. |
| GET · POST · PUT/PATCH · DELETE | `/locations` (`/{id}`) | `settings.manage` | Sites: geofence, Wi-Fi IP ranges, active. |
| GET | `/locations/{id}/qr?rotate=1` | `settings.manage` | Entrance QR payload (rotate to invalidate printed ones). |
| POST | `/locations/map-link` | `settings.manage` | `url`: a Google Maps link (short links followed, Google Maps addresses only). Returns `latitude`, `longitude`, `name`. |
| GET | `/audit-log?action=&type=&subject_id=&search=&from=&to=` | `settings.manage` | The company audit log, newest first (paged): `actor`, `action`, `subject`, `before`, `after`, `ip`. |
| GET · PUT | `/settings` | `settings.manage` | Company rules: weekend days, check-in verification, GPS accuracy, leave year basis, selfie, work modes, Telegram, `holidays_auto_import` (add each year's public holidays automatically; on by default). |

### Notifications

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/notifications` | any | Own notifications and unread count. |
| POST | `/notifications/{id}/read` · `/read-all` | any | Mark read. |
| POST | `/notifications/broadcast` | `settings.manage` | Announcement: `title`, `body`, optional `department_ids` (with sub-units) or `user_ids`. Returns `sent_to`. |
| POST · DELETE | `/devices` | any | Register or remove this phone's push token (`token`, `platform`). |

### Health

`GET /up` returns 200 when the application boots (used by load balancers and Docker).

## Not built yet

Endpoints the master plan implies, to be added with the roadmap in
[DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md#roadmap): NFC tag registration and
NFC punches, leave eligibility rules, and an OpenAPI description generated from the routes.
