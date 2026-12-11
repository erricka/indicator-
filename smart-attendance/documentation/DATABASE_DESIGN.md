# Database design

PostgreSQL 16. One **central** database for the platform and one **company** database per
company (`tenant_<code>`), created when the platform owner adds the company. This document
describes the schema as it is in the migrations today, how it maps to the entities suggested
in the [master plan §11](MASTER_PLAN.md#11-database-design), and the tables still to add.

- Central migrations: `backend/database/migrations/*.php`
- Company migrations: `backend/database/migrations/tenant/*.php` (run on every company by
  `php artisan tenants:migrate`)

Conventions: `bigint` identity keys, `timestamps` (`created_at`, `updated_at`) on every
table, all times stored in UTC and shown in the company's time zone, JSON as `jsonb`,
foreign keys declared in the database.

## Central database

| Table | Purpose | Key columns |
|---|---|---|
| `tenants` | One row per company. | `id` uuid · `name` · `code` unique (sign-in company code) · `database` unique · `status` (`provisioning`, `active`, `suspended`) · `timezone` (default Asia/Phnom_Penh) · `country_code` · `contact_name`, `contact_email` · `plan` · `max_employees` · `max_admins` (3) · `expires_at` · `settings` jsonb |
| `super_admins` | Platform owners. | `name` · `email` unique · `password` (bcrypt) · `last_login_at` |
| `refresh_tokens` | Platform owners' refresh tokens. | `user_id` · `token_hash` unique (SHA-256) · `family_id` · `expires_at` · `revoked_at` · `client`, `ip`, `user_agent` |
| `push_stats` | Push notifications per company per day, for monitoring. | `tenant_id` → tenants · `date` · `sent` · `failed` · `gone` (device tokens reported gone) · primary key (`tenant_id`, `date`) |
| `platform_audit_logs` | What platform owners did (company created, edited, suspended, admin password reset, failed company setups). Rows are only added. | `actor_id` → super_admins · `actor_name` · `tenant_id` → tenants · `action` · `subject_type`, `subject_id`, `subject_label` · `before`, `after` jsonb · `ip` · `user_agent` · `created_at` |
| `jobs`, `job_batches`, `failed_jobs` | Laravel queue tables (unused today: push messages are sent with Laravel's `defer()` after the response, not through the queue; a queue would add a delivery log and later retries). | |
| `cache`, `cache_locks` | Database cache fallback (Redis is used in production). | |

## Company database

### People and structure

| Table | Purpose | Key columns |
|---|---|---|
| `users` | Employees and their accounts (one table: every account is an employee). | `employee_code` unique (sign-in ID) · `name` · `email` unique, nullable · `phone` · `password` · `role` (`admin`, `supervisor`, `staff`) · `department_id` → departments · `position` · `shift_id` · `hire_date` · `status` (`active`, `inactive`) · `language` (`en`, `km`) · `attendance_rules` jsonb (per-person overrides, e.g. allowed modes) · `avatar_path` · `must_change_password` · `last_login_at` · `deleted_at` (soft delete) |
| `departments` | The company tree: branches, departments, teams. | `name` · `code` unique · `kind` · `parent_id` → departments · `head_user_id` · `default_shift_id` |
| `settings` | Company rules as key / value. | `key` · `value` jsonb. Keys: `weekend_days`, `checkin_verification`, `max_gps_accuracy_meters`, `leave_reset_basis`, `require_selfie`, `allowed_modes`, Telegram options |
| `refresh_tokens` | Employees' refresh tokens. | as in central, `user_id` → users |
| `device_tokens` | Phones registered for push, several per person. | `user_id` → users · `token` unique · `platform` · `last_seen_at` |
| `password_reset_codes` | "Forgot password" codes, stored only as a hash. | `user_id` → users · `code_hash` · `expires_at` (15 min) · `attempts` (5 allowed) · `used_at` · `created_at` |
| `notifications` | Notification history, read / unread. | `id` uuid · `type` · `notifiable` (morph) · `data` jsonb · `read_at` |
| `employment_history` | Job history: one row per period of unit, position, role, shift and status; the open row (`effective_to` empty) matches the person today. Rows are added by the User model's events. | `user_id` → users (restrict) · `department_id` + `department_name` (copied) · `position` · `role` · `shift_id` + `shift_name` (copied) · `status` · `effective_from`, `effective_to` · `reason` · `changed_by` → users · index (`user_id`, `effective_from`) |
| `audit_logs` | Who changed what in the company: people, structure, schedules, holidays, sites, settings, leave and missed-punch types, roster, announcements, balance adjustments. Passwords never, secrets masked. Rows are only added. | `actor_id` → users (restrict) · `actor_name` · `action` (e.g. `employee.updated`) · `subject_type`, `subject_id`, `subject_label` · `before`, `after` jsonb (only the changed fields) · `ip` · `user_agent` · `created_at` · indexes on `action`, `created_at`, (`subject_type`, `subject_id`) |

### Working time

| Table | Purpose | Key columns |
|---|---|---|
| `timetables` | A working period (session), e.g. Morning 08:00–12:00. An end at or before the start is an overnight session. | `name` · `start_time`, `end_time` · `break_minutes` (unpaid, 0) · `checkin_opens_before` (60 min) · `late_grace_minutes` (10) · `checkout_closes_after` (240) · `require_checkout` |
| `shifts` | A set of timetables worked on a day, as set up now (latest). | `name` · `color` · `is_default` · `weekdays` jsonb (sessions per weekday, null = the same every working day) |
| `shift_versions` | A shift's sessions and weekday pattern from a date on; the one in force on a day is the latest started on or before it. | `shift_id` → shifts · `effective_from` · `timetable_ids` jsonb · `weekdays` jsonb · `reason` · `changed_by` · unique (`shift_id`, `effective_from`) |
| `department_shift_history` | A unit's default shift from a date on. | `department_id` → departments · `shift_id` (null = company default) · `effective_from` · `changed_by` · unique (`department_id`, `effective_from`) |
| `shift_timetable` | Which timetables a shift has, in order. | `shift_id`, `timetable_id` (primary key together) · `position` |
| `holidays` | Public and company holidays. A switched-off holiday is an ordinary working day. | `date` · `name` · `local_name` (Khmer) · `type` · `source` (`manual`, `import`) · `active` · unique (`date`, `name`) |
| `schedule_overrides` | Roster: date ranges where a person or unit is off or works another shift. | `user_id` or `department_id` · `start_date`, `end_date` · `kind` · `shift_id` · `note` · `created_by` |
| `locations` | Work sites. | `name` · `code` · `address` · `kind` (`circle`, `polygon`) · `latitude`, `longitude`, `radius_meters` (150) · `polygon` jsonb · `ip_ranges` jsonb (office Wi-Fi) · `qr_secret` (entrance QR) · `active` |
| `department_location`, `location_user` | Which sites a unit or a person may use. | composite primary keys |

Which shift applies on a date: a roster override for the person, else one for their own
unit, else the person's shift **on that date** (`employment_history`), else their unit's
default shift on that date (`department_shift_history`), else the company default shift. The
shift's sessions are those of its version in force on that date (`shift_versions`). Weekends
come from the shift's `weekdays` pattern when it has one, else `settings.weekend_days`;
holidays from `holidays`.

### Attendance

| Table | Purpose | Key columns |
|---|---|---|
| `attendance_punches` | Every clock-in and clock-out. | `user_id` · `work_date` · `timetable_id` (session) · `type` (`in`, `out`) · `punched_at` · `status` (`normal`, `late`, `early`, `rest_day`) · `offset_minutes` · `mode` (`office`, `remote`, `field`) · `source` (`app`, `admin`, `correction`) · `verified_by` (`gps`, `ip`, `qr`) · `latitude`, `longitude`, `accuracy`, `mocked` · `ip` (server-observed) · `device` · `location_id`, `distance_meters` · `selfie_path` · `note` · `created_by` |
| `attendance_audits` | Before / after of every manual change or approved correction. | `punch_id` · `employee_id` · `actor_id` · `action` (`create`, `update`, `delete`, `correction`) · `before`, `after` jsonb · `reason` |
| `correction_types` | Missed-punch categories. | `name` · `code` unique · `requires_attachment` · `active` |
| `attendance_corrections` | Missed-punch requests. | `user_id` · `work_date` · `timetable_id` · `punch_type` · `requested_time` · `correction_type_id` · `reason` · `attachment_path` · `status` (`pending`, `approved`, `rejected`, `cancelled`) · `approver_id` · `decided_by`, `decided_at`, `response_note` · `punch_id` (the punch it created) |
| `overtime_requests` | Overtime requests (beyond the plan). | `user_id` · `work_date` · `start_time`, `end_time`, `minutes` · `reason` · status and decision columns as above |

Key constraints and indexes on punches: unique (`user_id`, `work_date`, `timetable_id`,
`type`) so a session cannot be clocked into twice, and an index on (`work_date`, `user_id`)
for daily reports.

### Leave

| Table | Purpose | Key columns |
|---|---|---|
| `leave_types` | Configurable leave types. | `name` · `code` unique · `days_per_year` · `is_paid` · `requires_attachment` · `min_service_months` (0 = anyone) · `color` · `active` · `position` |
| `leave_balances` | One row per person, type and leave year. | `user_id` · `leave_type_id` · `period_start`, `period_end` · `entitled_days` · `used_days` · unique (`user_id`, `leave_type_id`, `period_start`) |
| `leave_requests` | Leave applications. | `user_id` · `leave_type_id` · `start_date`, `end_date` · `part` (`full`, `am`, `pm`, `time`) · `start_time`, `end_time` · `days` (working days) · `reason` · `attachment_path` · status and decision columns as above · index (`user_id`, `start_date`, `end_date`) |

| `leave_balance_transactions` | The leave ledger: every change to a balance. Rows are only added. | `leave_balance_id` → leave_balances · `user_id`, `leave_type_id` · `kind` (`grant`, `adjustment`, `policy`, `use`, `return`, `opening`, `opening_use`) · `days` (+ adds, − takes) · `leave_request_id` · `reason` · `actor_id` · `created_at` |

`entitled_days` always equals the sum of the entitlement rows (grant, adjustment, policy,
opening) and `used_days` minus the sum of the usage rows (use, return, opening_use);
`App\Services\LeaveLedger` is the only code that changes either, inside one transaction.
Pending days are computed from pending requests; remaining = entitled − used − pending.
The yearly renewal adds a new `leave_balances` row (with its `grant` row) and never changes
older ones.

## Mapping to the plan's suggested entities

| Plan entity | Today | Notes |
|---|---|---|
| tenants | `tenants` | |
| tenant_database_connections | `tenants.database` | One database user for all; per-company credentials are open decision 1. |
| platform_users | `super_admins` | |
| authentication_clients | `refresh_tokens.client` | Clients are `web` / `mobile`; no third-party client registry. |
| roles, permissions, role_permissions, user_roles | `users.role` + code (`Role::permissions()`) | Three fixed roles. Tables are needed only for custom roles. |
| tenant_provisioning_logs | `platform_audit_logs` (`company.created`) | Failed attempts are logged in `platform_audit_logs` and shown on the Monitoring page. |
| platform_audit_logs | `platform_audit_logs` | |
| company_settings | `settings` | |
| departments, organizational_units, branches | `departments` with `kind` and `parent_id` | One tree for all three. |
| employees, employee_profiles | `users` | One table; profile fields on the row. |
| employee_employment_history | `employment_history` | |
| public_holidays | `holidays` | With an `active` flag. |
| working_days | `settings.weekend_days` + `schedule_overrides` | Weekly pattern per shift: `shifts.weekdays` / `shift_versions.weekdays`. |
| working_hours, timetables | `timetables` | |
| break_periods | gaps between timetables | Gaps between timetables, plus `timetables.break_minutes` (unpaid break). |
| shifts | `shifts`, `shift_timetable` | |
| shift_assignments | `users.shift_id`, `departments.default_shift_id`, `schedule_overrides` | Effective-dated through `employment_history`, `department_shift_history` and `shift_versions`. |
| work_locations | `locations`, `department_location`, `location_user` | |
| nfc_tags | — | **To add** (roadmap 6). |
| attendance_records, attendance_events | `attendance_punches` | Day records are computed, not stored. |
| attendance_corrections, missed_attendance_requests, missed_attendance_approvals | `attendance_corrections` (+ `attendance_audits`) | Decision columns on the request row (one approval step). |
| leave_types, leave_policies | `leave_types` + `settings.leave_reset_basis` | Eligibility rules **to add** (roadmap 8). |
| employee_leave_balances | `leave_balances` | |
| leave_balance_transactions | `leave_balance_transactions` | |
| leave_requests, leave_approvals | `leave_requests` | Decision columns on the request row. |
| notifications | `notifications` | |
| user_devices | `device_tokens` | |
| notification_logs | — | Delivery log **to add** if needed. |
| audit_logs | `audit_logs` + `attendance_audits` (punch changes) | |

## Data retention

- People are deactivated (`status = inactive`) or soft-deleted, never removed through the
  API; their punches, requests and balances stay.
- Requests are cancelled or rejected, never deleted.
- Old leave years are kept as separate balance rows.
- An admin can delete a wrong punch; its previous state stays in `attendance_audits`.
- Holidays can be switched off (`active`) instead of deleted. Departments can still be deleted
  outright, except those with sub-units or people; a deactivation flag is on the roadmap.
- The ledger, job history and audit log reference people with `restrict`, so a person with any
  history cannot be hard-deleted by mistake. Older tables (punches, requests, balances) still
  cascade; people are never hard-deleted through the API, and changing those to `restrict` is
  a small follow-up migration.
- The audit log keeps what deleted departments and holidays were.

## Tables still to add (sketch)

The effective-dated shift assignment table sketched earlier is no longer needed: dated
shifts are covered by `employment_history`, `department_shift_history` and `shift_versions`.

```sql
-- Roadmap 6: NFC tags.
create table nfc_tags (
  id bigint generated always as identity primary key,
  location_id bigint not null references locations(id),
  uid text not null unique,             -- tag serial, informational only
  secret text not null,                 -- signs the rotating payload written to the tag
  active boolean not null default true,
  last_counter bigint not null default 0,  -- replay protection
  created_at timestamptz not null default now()
);
```
