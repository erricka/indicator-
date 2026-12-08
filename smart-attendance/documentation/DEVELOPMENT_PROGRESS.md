# Development progress

Status of KHCOLO Atten against the [master plan](MASTER_PLAN.md), checked against the code
and tests on **2 December 2026**. Every line says what exists, where to find it, and what is
missing. Update this file whenever a gap is closed.

Legend: ✅ built and tested · 🟡 partly built (the gap is described) · ❌ not built ·
➕ built beyond the plan.

## Summary

The platform runs end to end: the platform owner creates a company, which gets its own
PostgreSQL database and admin accounts; staff check in on the phone with GPS, Wi-Fi IP or a
site QR code; leave, missed-punch and overtime requests go to the department head and back
with push notifications; HR sees live attendance and monthly reports on the web and on the
phone. All three apps use one API, in English and Khmer.

Since the first audit, roadmap steps 1–3 are done: an **audit log** of admin actions
(company and platform), a **leave ledger** (every balance change kept), and **job history**
(unit, position, role, shift and status per period). Also done: **reports** (step 7: daily
report, Excel and PDF, filters by status, leave type and shift), **holidays** (step 9: switch a
holiday off, automatic yearly import), **accounts** (step 10: "forgot password", staff phone and
photo, every request on the staff web portal), **platform monitoring** (step 11), and
**dated schedules and overnight shifts** (steps 4 and 5: shift changes take effect on a date,
weekday patterns, night sessions, unpaid breaks). See the [change log](#change-log).

What the plan asks for that is **not built yet**, most important first:

1. **NFC attendance** (§8.4). QR entrance codes exist as an alternative. Needs decision 8.
2. **A company-defined leave year** and further eligibility rules (probation) (§6.1, §6.3). Need decisions 3–5. Minimum service per leave type is built.
3. **Frontend and performance tests** (§14 phase 9).
4. **Hardening**: a database login per company (decision 1), database TLS, an OpenAPI file,
   dependency scanning.
5. **Official holiday source** (decision 6): Cambodian holidays come from the National Bank of Cambodia's yearly list (nbc.gov.kh); other countries still use Nager.Date.
6. **Smaller gaps**: password codes by SMS (email only today), a company-default-shift history
   (changing which shift is the company default applies to the past), and session times that
   change on a date (a session's times edit in place; lateness is stored on each punch, so
   past lateness never changes).

The [roadmap](#roadmap) orders these, and [open decisions](#open-decisions) lists the
twelve business questions still to confirm, with what the system does today.

> **Process note (rule 18).** The plan asks for phase-by-phase delivery, each phase gated by
> its acceptance tests. This codebase was built before the plan arrived, with the phases
> developed side by side. From now on, the roadmap below is worked through in that gated way.

---

## §2 System architecture

### 2.1 Multi-tenancy

| Requirement | Status | Where / gap |
|---|---|---|
| One central database for the platform | ✅ | `tenants`, `super_admins`, platform refresh tokens, queue tables. |
| New PostgreSQL database per company, created automatically | ✅ | `app/Tenancy/TenantProvisioner.php`, `TenantDatabase.php`. Test: `test_super_admin_creates_a_company_with_its_own_database`. |
| Migrations and default configuration on creation | ✅ | Settings, timetables, default shift, leave types (18/7/90/30), missed-punch types, head-office unit. |
| First admin account(s) created | ✅ | Three admin accounts by default (`tenancy.default_admin_count`), one-time passwords returned once. |
| Tenant data isolated | ✅ | Separate databases; tokens carry the company id and only open that database. Test: `test_companies_are_isolated_from_each_other`. |
| Each company has its own policies | ✅ | `settings` table in each company database. |
| Failure recovery during provisioning | ✅ | A failure drops the half-made database and removes the company record; the code can be reused. Test: `test_a_failed_database_setup_leaves_no_half_made_company_and_can_be_retried`. |
| Provisioning log | 🟡 | Successful creations are in the platform audit log (`company.created`); a failed attempt is returned to the platform owner and logged, not stored. |
| Separate database credentials per company | ❌ | One database user creates and uses all company databases. See decision 1. |

### 2.2 Authentication and SSO

| Requirement | Status | Where / gap |
|---|---|---|
| JWT access tokens | ✅ | RS256, 15 minutes (`JWT_ACCESS_TTL`), public key at `/.well-known/jwks.json`. |
| Refresh tokens with rotation | ✅ | 30 days, stored hashed, rotated on each use; reusing an old one revokes the whole family. Test: `test_refresh_tokens_rotate_and_reuse_revokes_the_family`. |
| Tenant-aware, role-based tokens | ✅ | Claims `typ`, `tid`, `tcode`, `role`. Suspended or expired companies stop working at once. Tests: `test_suspended_companies_…`, `test_expired_subscriptions_block_sign_in`. |
| Session expiry and logout | ✅ | `POST /auth/logout` revokes the refresh token family. |
| Sign-in QR code | ✅ | HR's "Connect their phone" QR holds the company, employee ID and a one-time code (`grant_type=invite`): scanning it in the app signs the person in with nothing to type. Shown again it is the same code until it is used or 7 days pass; leavers' codes stop working; the phone check by text still applies. Only a random value is stored, the code is derived from it with the app key. Test: `QrSignInTest`. |
| Single sign-on | 🟡 | One token service for web and phone, and other services can verify tokens with the JWKS. No external identity provider (Google, Microsoft, SAML/OIDC). See decision 2. |
| Password reset | ✅ | "Forgot password" on the web and in the app: a six-digit code by email (stored hashed, 15 minutes, five tries, one use, rate limited); with no email on the account, admins and the person's unit head are notified to reset it. The answer never reveals whether an account exists. Admins also reset passwords; the platform owner resets company admins. Test file: `PasswordResetTest`. 🟡 No SMS codes. |

## §3 Roles and permissions

Roles are `admin`, `supervisor`, `staff` inside a company, and the platform owner (super
admin) in the central database. Each role maps to a fixed set of permissions
(`app/Enums/Role.php`, `Permission.php`), checked by route middleware and, for supervisors,
by department scope (`User::manages()`).

| Role | Status | Gaps |
|---|---|---|
| Super admin | ✅ create, view, edit, suspend / activate companies, reset admin passwords, plan limits (admin and employee seats), expiry date; every action in the platform audit log (`platform_audit_logs`). — *Platform monitoring* ✅: per company active employees against seats, phones, check-ins today, last activity, database size, push delivered / failed over 7 days, and failed company setups, with "needs attention" flags (`GET /central/monitoring`, `MonitoringTest`). |
| Tenant admin | ✅ all listed permissions except the gap. | 🟡 *Company information*: name, code and timezone are set by the platform owner; admins manage settings, not the company name. |
| Supervisor | ✅ department reports (read-only), live check-in monitoring, edit punches of their own people (audited), add staff to their own departments, approve / reject with a reply. Test: `test_supervisors_add_staff_to_their_own_department_only`, `test_reports_are_scoped_by_role`. | — |
| Staff | ✅ own attendance, reports, check-in / out, schedule, balances, requests and status, notifications; their own phone number, photo, language and password (`ProfileTest`). | Name, email and position stay with HR. |
| Custom roles | ❌ | Not in the plan's must-haves, but the suggested `roles` / `permissions` tables would allow them. Today the three role sets are defined in code. |

## §4 Company structure

| Requirement | Status | Where / gap |
|---|---|---|
| Create, edit, delete departments | ✅ | A unit with sub-units cannot be deleted. Test: `test_admins_build_their_own_company_structure`. |
| Organisational units, branches | ✅ | One tree of units, each with a kind (branch, department, team…). |
| Department heads, supervisors | ✅ | `head_user_id`; requests go to the nearest head up the tree, else an admin. |
| Assign and transfer employees | ✅ | Editing an employee's unit. |
| Reporting relationships | ✅ | Through the unit tree and heads. |
| Deactivate departments | ❌ | Delete only. |
| History intact after changes | ✅ | Attendance stays with the person. **Job history** (`employment_history`) keeps every period of unit, position, role, shift and status, with when it took effect, why and who recorded it; unit and shift names are copied so they survive renames and deletions. Test file: `EmploymentHistoryTest`. |

## §5 Attendance configuration

| Requirement | Status | Where / gap |
|---|---|---|
| Public holidays: import | ✅ | Cambodia: imported per year from the National Bank of Cambodia's public holiday list (English and Khmer names); added once the bank publishes the year. Other countries: Nager.Date. See decision 6. |
| Holidays on the calendar, manual add / edit | ✅ | Web *Holidays* and *Calendar*; phone calendar. |
| Deactivate holidays | ✅ | A switch per holiday (`active`): a switched-off holiday is an ordinary working day, stays listed, and is not brought back by a later import. Test: `test_a_switched_off_holiday_is_an_ordinary_working_day`. |
| Yearly updates | ✅ | `holidays:import` runs daily: adds this year if missing and next year from November, once per year, for companies with *Add public holidays automatically* on (the default). Dates the company changed or switched off are kept; admins get a notification to check the new dates; a failed download is retried the next day. Tests: `test_public_holidays_are_added_every_year_without_anyone_asking`, `test_importing_again_keeps_the_companys_own_changes`, `test_a_failed_download_is_tried_again_the_next_day`. |
| Holidays excluded from working days and reports | ✅ | Test: `test_weekends_holidays_leave_and_days_off_are_not_counted_as_absent`. |
| Different calendars per company | ✅ | Holidays live in each company database. |
| Working hours, multiple periods | ✅ | Timetables (e.g. Morning 08:00–12:00, Afternoon 13:00–17:00), each with check-in window, late grace and check-out window. |
| Break periods | ✅ | A gap between sessions is rest; a session can also have an unpaid break (`break_minutes`), taken off worked time when the person was there at the session's middle. Test: `test_an_unpaid_break_is_taken_off_a_full_session`. |
| Schedules per department / employee | ✅ | Department default shift, employee shift, date-ranged roster overrides (day off, other shift). |
| Effective dates, future schedules | ✅ | A person's shift and unit come from their job history on each date; a unit's default shift (`department_shift_history`) and a shift's sessions and pattern (`shift_versions`) change on a chosen date, earlier days keep theirs; upcoming changes are shown. Roster overrides can be future-dated. Tests: `test_changing_a_shifts_sessions_from_a_date_keeps_earlier_days_as_they_were`, `test_a_units_default_shift_changes_on_a_date`. |
| Weekends | ✅ | Configurable weekend days per company. |
| Shifts: create, edit, assign | ✅ | Shifts are ordered sets of timetables. |
| Different shifts on different weekdays | ✅ | A shift can set sessions per weekday (e.g. Saturday mornings); days without sessions are its rest days. Test: `test_a_weekday_pattern_makes_saturday_a_half_day`. |
| Shifts that cross midnight | ✅ | A session ending at or before its start (22:00–06:00) belongs to the day it starts; check-in after midnight stays on that day while the session is open; missed punches, admin edits, reports and reminders follow. Tests: `test_an_overnight_session_belongs_to_the_day_it_starts`, `test_a_missed_overnight_check_out_lands_on_the_next_morning`. |
| Historical timetable configurations | 🟡 | Which sessions a shift has is versioned by date. A session's own times still edit in place; lateness is stored on each punch when it is made, so past lateness never changes. |
| Work locations | ✅ ➕ | Circle or polygon geofences, Wi-Fi IP ranges, rotating entrance QR codes; assigned to units or people. Position can be set by pasting a Google Maps link, short links included (`POST /locations/map-link`; only Google Maps addresses are fetched). Test file: `WorkSiteMapLinkTest`. |

## §6 Leave

| Requirement | Status | Where / gap |
|---|---|---|
| Default types 18 / 7 / 90 / 30 days | ✅ | Seeded per company, editable. See decisions 4 and 5. |
| Create, edit, activate / deactivate types, paid / unpaid, attachment required | ✅ | |
| Change entitlements | ✅ | Per type and per person (balance adjustment). |
| Eligibility rules | 🟡 | Per leave type, *months of service required* (counted from the hire date; 0 = anyone), refused with `NOT_ELIGIBLE`. Test: `test_leave_with_a_minimum_service_rule_is_refused_until_the_person_is_eligible`. Probation status and other rules are not built. |
| Workflow steps 1–10 | ✅ | Counted in working days; half-day and hourly leave. Tests: `test_leave_is_counted_in_working_days_and_routed_to_the_department_head`, `test_head_approves_balance_is_used_and_the_staff_member_gets_a_push`, `test_hourly_and_half_day_leave_count_a_share_of_the_day`. |
| Balances checked | ✅ | Test: `test_leave_beyond_the_balance_is_refused`; cancelling or revoking restores it (`test_cancelling_pending_leave_…`). |
| Automatic yearly renewal, history kept | ✅ | `leave:rollover` daily; one balance row per person, type and leave year. Tests: `test_balances_renew_every_year_and_old_years_are_kept`, `test_leave_can_renew_on_the_hire_anniversary_instead`. |
| Reset basis configurable | 🟡 | Calendar year or hire anniversary; no company-defined leave year. See decision 3. |
| Transaction-based balance history, audit trail of adjustments | ✅ | `leave_balance_transactions`: yearly grant, leave taken, leave given back, HR adjustment (reason required), leave-type change; the balance always equals the sum of its rows. Shown on the web (HR and staff) and in the phone app. Balances from before the ledger got opening rows. Test file: `LeaveLedgerTest`. |

## §7 Missed attendance

| Requirement | Status | Where / gap |
|---|---|---|
| Request: in / out, date, session, time, reason, optional photo | ✅ | Test: `test_missed_attendance_with_a_photo_is_approved_into_a_punch`. |
| Dynamic types (Normal on site, Forget) | ✅ | `correction_types`; per type: active, attachment required. |
| Per-type business rules | 🟡 | Only "attachment required" is configurable. |
| Head notified, decides with a reply, staff notified | ✅ | Test: `test_rejected_requests_tell_the_staff_member_why`. |
| Approved → attendance corrected, original state and history kept | ✅ | Creates a punch with source `correction` and an audit record (before / after). |
| Admin: view all, edit records, history, pending / decided | ✅ | Web *Missed punches*, *Check-ins* (edit with reason, audit trail). |
| Repeated missed-attendance cases | 🟡 | Monthly report shows missing punches per person; no report of repeat requests. |
| All manual attendance changes audited | ✅ | `attendance_audits`. |

## §8 Check-in / check-out

| Requirement | Status | Where / gap |
|---|---|---|
| Simple DingTalk-style screen | ✅ | One big button per session, live map, status, today's schedule, history. |
| GPS: coordinates, accuracy, timestamp, geofence, stored | ✅ | Also refuses mock locations, poor accuracy and stale fixes. Tests in `AttendancePunchTest`. |
| IP: server-observed, stored, supplementary | ✅ | `$request->ip()` (with `TRUSTED_PROXIES`); an IP the phone sends is ignored. Office Wi-Fi ranges can verify on their own only if the company chooses `gps_or_ip`. Test: `test_the_same_punch_cannot_be_recorded_twice_and_the_server_seen_ip_is_stored`. |
| Duplicate punches prevented | ✅ | Client state check plus a unique index. Same test. |
| NFC attendance | ❌ | See decision 8 and roadmap item 6. |
| ➕ | | Remote and field work modes, entrance QR codes, optional selfie, biometric unlock, check-in reminders. |

## §9 Reporting

| Requirement | Status | Where / gap |
|---|---|---|
| Company, department, employee reports | ✅ | Monthly report and weekly grid, scoped by role; HR on the phone sees any employee's last 7 days. |
| Late, early, absence, leave, missed | ✅ | Counted per person in the monthly summary and dashboard; the **daily report** (`GET /reports/daily`) lists each late arrival, early departure, absence, missing punch and leave day, with totals per kind. Test: `test_the_daily_report_lists_late_absent_and_leave_days_with_filters`. |
| Check-in / check-out history | ✅ | Web *Check-ins* by date range; phone history. |
| Supervisor and staff scopes | ✅ | Test: `test_reports_are_scoped_by_role`. |
| Calculation rules | ✅ | Holidays, weekends, schedules, late, early, missing punches, approved leave vs absence, part-day leave, several sessions, rest days, and days before someone started (hire date, or account creation) are never absences. Tests: `test_monthly_summary_counts_only_working_days`, `test_nobody_is_absent_before_their_first_day` and others. Overnight shifts are covered too (see §5.3). |
| Filters: date range, department, employee, location | ✅ | `from`, `to`, `month`, `department_id`, `user_id`, `location_id`, `search`, all on the web report screen. |
| Filters: status, leave type, shift | ✅ | `status` (late, early, absent, missing, leave, present, rest-day work), `leave_type_id`, `shift_id` (own shift, else the unit's, else the company default). Test: `test_monthly_filters_and_excel_export`. |
| Export CSV | ✅ | Monthly summary and daily timesheet; opens correctly in Excel; formula injection blocked. Test: `test_csv_export_is_excel_friendly_and_safe`. |
| Export Excel (.xlsx), PDF | ✅ | `format=xlsx`: a real workbook (bold frozen header, numbers as numbers, text never run as a formula), written without a library (`App\Support\XlsxWriter`). PDF: *Print / Save as PDF* on the web, an A4 landscape layout with company, period and filters; the browser shapes Khmer text correctly, which server-side PDF libraries do poorly. Test: `test_monthly_filters_and_excel_export`. |
| Same numbers on screen and in files | ✅ | Both come from `ReportService`. |

## Phone app updates

| Requirement | Status | Where / gap |
|---|---|---|
| Updates without reinstalling | ✅ | Each Render deploy builds the app's Android code (`expo export`) into `public/updates/{runtime version}` and the installed app downloads it on start-up (Expo Updates protocol 1, `GET /api/v1/app/update`, `AppUpdateController`); it switches to it the next time it is opened, and checks again when brought back after 30 minutes. Settings shared by the APK and the updates: `infrastructure/render/phone-app.env`. Test: `AppUpdateTest`. |
| Native changes | ✅ | Raise `RUNTIME_VERSION` in `mobile/app.config.ts` whenever native parts change (a native library, permission, Firebase project) and build a new APK. Older installs then get no code updates and show "A new version of the app is available" with the `ANDROID_APP_URL` download link (`GET /api/v1/app/latest`). |
| Signed updates | 🟡 | Updates are fetched over HTTPS from the company's own server; they are not code-signed. |

## §10 Notifications

| Requirement | Status | Where / gap |
|---|---|---|
| Leave / missed-punch submitted, approved, rejected | ✅ | To the approver, then to the staff member, in each person's language. |
| Check-in and check-out reminders | ✅ | `attendance:remind` every 5 minutes, once per session (no duplicates). |
| Admin announcements | ✅ | To everyone or chosen units; on the web and now on the phone. |
| History, read / unread | ✅ | Stored per company. Tapping one opens it in full (`GET /notifications/{id}`, which marks it read) with a button to the related screen, on the phone and on the web. Test: `QrSignInTest::test_a_notification_opens_in_full_and_is_marked_read`. |
| Shown on the phone | 🟡 | Every kind (requests, decisions, late alerts, reminders, announcements, holiday imports, password-reset requests) is pushed to staff and managers once Firebase is set up (the service account key as the Render secret file `firebase-service-account.json` or the `FIREBASE_SERVICE_ACCOUNT_JSON` variable, which names the project too, and the app built with the project's `google-services.json`, as the 1.3 APK is); a push opens the notification in full. Until then the app checks every 30 seconds while it runs and shows new ones on the phone itself; it cannot while the app is closed. |
| Device registration, several devices | ✅ | `device_tokens`; tokens a phone no longer accepts are removed. Test: `test_devices_expo_reports_as_gone_are_removed`. |
| Failed delivery | 🟡 | Sent right after the response with two retries; failures are logged and dead tokens removed. No delivery log and no later retry (a queue would add both). |
| Push to the web app | 🟡 | The web shows notifications in-app (bell); no browser push. See decision 12. |

## §11 Database

Current schema and how it maps to the suggested entities: [DATABASE_DESIGN.md](DATABASE_DESIGN.md).
Built since the first audit: `audit_logs`, `platform_audit_logs`, `leave_balance_transactions`,
`employment_history`. Still missing: `nfc_tags`, shift assignments with effective dates, break
periods, a provisioning log for failed attempts, a notification delivery log.

Retention: people are deactivated, never deleted (there is no delete endpoint, and the new
history tables refuse a hard delete of a person who has history); requests are cancelled, never
deleted; punches deleted by an admin keep their previous state in the attendance audit; ledger,
job history and audit rows are only ever added. Departments and holidays can be deleted outright,
but the audit log keeps what they were (🟡).

## §12 Applications

| Application | Status | Gaps |
|---|---|---|
| Super admin web | ✅ companies, creation, status, suspend / activate, admin password reset. | 🟡 monitoring (see §3). |
| Tenant admin web | ✅ dashboard, employees, structure, sites, schedules, roster, holidays, attendance, leave, missed punches, overtime, check-ins, reports, announcements, settings. | — |
| Supervisor web | ✅ same app, limited by permissions and department scope. | — |
| Staff web portal | ✅ personal dashboard, attendance, calendar, leave balances with history, **leave, missed-punch and overtime requests** (apply with the approver shown, follow, withdraw while pending; a calendar day opens them pre-filled), profile (phone, photo), forgot password. | Check-in itself is phone-only, by design. |
| Phone app | ✅ sign-in (with invite QR), home, check-in / out, GPS map, schedule, history, monthly report, balances, leave, missed punch, overtime, request status, notifications, profile, English / Khmer. ➕ HR mode for admins and supervisors (team today, approvals, employees, announcements). | ❌ NFC. |

## §13 Security

See [SECURITY.md](SECURITY.md). Built: JWT with rotation, RBAC and department scope,
database-per-company isolation, permission middleware, bcrypt hashing, validation on every
input, upload type and size limits, rate limits on sign-in and the API, attendance audit,
parameterised queries, cross-company tests, push tokens kept per company, server-side checks
of GPS, IP and punch state, audit log of admin and platform actions. Gaps: per-company
database credentials, database TLS between servers (configuration), automated security scanning.

## §15 Acceptance tests

96 backend feature tests (672 assertions) run against real PostgreSQL databases
(`php artisan test`). Phone app: 18 unit tests (`npm test`). Web: type checks only.

| Area | Criterion | Test / status |
|---|---|---|
| Multi-tenant | Creating a company provisions a database | ✅ `test_super_admin_creates_a_company_with_its_own_database` |
| | A cannot access B | ✅ `test_companies_are_isolated_from_each_other` |
| | Provisioning failures are recoverable | ✅ `test_a_failed_database_setup_leaves_no_half_made_company_and_can_be_retried` |
| | Sign-in resolves the right database | ✅ `test_staff_sign_in_with_company_code_and_employee_id_and_get_a_tenant_token` |
| Attendance | Check in and out | ✅ `test_a_full_day_is_four_punches_graded_against_the_timetables` |
| | Duplicates prevented, GPS and IP recorded | ✅ `test_the_same_punch_cannot_be_recorded_twice_and_the_server_seen_ip_is_stored` |
| | Respects shifts | ✅ `test_clock_in_opens_one_hour_before_the_session`, `test_missing_the_morning_still_lets_you_clock_in_for_the_afternoon` |
| | NFC tags validated | ❌ not built |
| | Overnight shifts | ✅ `test_an_overnight_session_belongs_to_the_day_it_starts`, `test_a_missed_overnight_check_out_lands_on_the_next_morning` |
| Leave | Balances, approval uses balance, rejection does not | ✅ `test_head_approves_balance_is_used_…`, `test_rejected_requests_tell_the_staff_member_why`, `test_leave_beyond_the_balance_is_refused` |
| | Yearly reset keeps history | ✅ `test_balances_renew_every_year_and_old_years_are_kept`, `test_a_new_leave_year_opens_with_its_own_grant_and_old_rows_stay`, `test_every_change_is_a_ledger_row_and_the_balance_always_matches_it` |
| | Ineligible employees refused | ✅ `test_leave_with_a_minimum_service_rule_is_refused_until_the_person_is_eligible` (minimum service); 🟡 no probation or other rules |
| Missed attendance | Submit, approve / reject, notify, corrects attendance, audited | ✅ `test_missed_attendance_with_a_photo_is_approved_into_a_punch`, `test_rejected_requests_tell_the_staff_member_why`, `test_only_the_requesters_managers_can_decide` |
| Reporting | Holidays, weekends, leave vs absence | ✅ `test_weekends_holidays_leave_and_days_off_are_not_counted_as_absent`, `test_monthly_summary_counts_only_working_days`, `test_a_switched_off_holiday_is_an_ordinary_working_day` |
| | Filters and exports | ✅ `test_the_daily_report_lists_late_absent_and_leave_days_with_filters`, `test_monthly_filters_and_excel_export`, `test_csv_export_is_excel_friendly_and_safe` |
| | Totals match records | 🟡 covered indirectly by the monthly tests; leave totals are checked against their ledger (`LeaveLedger::consistent`) |
| Permissions | Super admin manages companies; admin limited to own company; supervisor to own units; staff to own records | ✅ `test_super_admin_resets_the_company_admin_password`, `test_company_users_cannot_use_platform_routes`, `test_supervisors_add_staff_to_their_own_department_only`, `test_staff_cannot_manage_people_and_invite_codes_link_the_app`, `test_reports_are_scoped_by_role` |

## Development rules (from the first version of the plan)

| Rule | Status |
|---|---|
| 1 Production-oriented | ✅ The browser demo is a separate build (`web/src/demo`, `demo/`) and never runs in production. |
| 2–5 Clean architecture, logic in the backend, reusable components | ✅ Services in `backend/app/Services`; shared UI kits in `web/src/components` and `mobile/src/components/ui`. |
| 6 Migrations and seeders | ✅ Central and company migrations; company defaults seeded at creation; `demo:seed`, `platform:owner`. |
| 7–8 Nothing hardcoded, all rules in the admin portal | ✅ for hours, holidays, leave types, shifts, units, rules. 🟡 role permission sets are fixed in code. |
| 9 Preserve history | ✅ ledger, job history and audit log are append-only; 🟡 departments and holidays can still be deleted (see §11). |
| 10 Transactions for critical operations | ✅ provisioning seed, leave decisions, approvals. |
| 11 Validation and error handling | ✅ consistent JSON errors with codes, translated. |
| 12 Audit logging of admin actions | ✅ company audit log and platform audit log (`AuditLogTest`); attendance keeps its own audit. |
| 13 API documentation | ✅ [API_DESIGN.md](API_DESIGN.md). No OpenAPI file yet. |
| 14 Tests per module | 🟡 backend yes; web and phone UI tests missing. |
| 15–17 README, progress document, environment and deployment docs | ✅ README files, this document, [infrastructure/deployment](../infrastructure/deployment/README.md). |
| 18 Phase gating | ❌ so far (see process note). |
| 19 No invented business rules | 🟡 assumptions were made to ship a working system; they are listed under open decisions for confirmation. |
| 20 One API for all apps | ✅ |

---

## Open decisions

What the system does today for each question, and what changes if the answer differs.

| # | Question | Today (assumption) | If decided otherwise |
|---|---|---|---|
| 1 | Separate database per company, with separate credentials? | Separate database per company ✅; one database user for all of them. | Per-company PostgreSQL roles with access to their own database only, credentials stored encrypted in `tenants`. Medium effort. |
| 2 | JWT SSO or an external identity provider? | Built-in OAuth2-style token endpoint with RS256 JWTs; JWKS published so other systems can trust the tokens. | Add "Sign in with Microsoft / Google" (OIDC) per company as another way to get the same tokens. Medium. |
| 3 | Leave year: 1 January, hire anniversary or company date? | Per company: calendar year (default) or hire anniversary. | Company-defined start date: small change in `LeaveService` periods. |
| 4 | Special leave 90 days: per year or per application? | 90 days **per year**, attachment required. | A per-request maximum needs a new field on leave types. Small. |
| 5 | Unpaid leave 30 days: entitlement or limit? | 30 days **per year**, counted like other balances. | A soft limit (warning, admin override). Small. |
| 6 | Official holiday source? | Decided: the National Bank of Cambodia's list (nbc.gov.kh/en/news/public-holiday and /km/), added automatically every year once published (and on demand), then editable; a day can be switched off. Other countries: Nager.Date. | If the bank changes its page layout the import stops with an error and is retried daily; HR can still add holidays by hand. |
| 7 | GPS radius? | Per site, default 150 m (circle) or a polygon; GPS accuracy must be 50 m or better (company setting). | Change the defaults. |
| 8 | NFC hardware? | Not built. QR posters at entrances (rotating code) serve the same purpose today. | Recommended: NTAG213/215 stickers at each site holding a signed, rotating code, checked by the server together with GPS (a tag ID alone can be copied). Needs a native phone build (not Expo Go). Medium. |
| 9 | Leave approval: supervisor only, or supervisor and admin? | One step: the head of the requester's unit (nearest head up the tree), or an admin if there is none; admins can also decide. | Two-step approval needs a step table and UI. Medium. |
| 10 | Corrections only after approval? | Yes: a missed-punch request changes attendance only once approved. Admins can edit punches directly, with a reason, audited. | — |
| 11 | Several branches and locations per company? | Yes: units can be branches, and any number of sites. | — |
| 12 | Push service? | Expo push (delivers through FCM on Android and APNs on iOS). Web: in-app notifications. | FCM directly, or OneSignal; browser push for the web app. Small to medium. |

---

## Roadmap

Ordered by dependency and value. Each step is finished only when its acceptance tests pass
(rule 18). Sizes: S ≈ 1–2 days, M ≈ 3–5 days, L ≈ 1–2 weeks.

| Step | Work | Plan | Size | Depends on |
|---|---|---|---|---|
| 1 | ✅ **Audit log** (done 1 Dec 2026): `audit_logs` and `platform_audit_logs`, web viewers. | §7.4, §13, rule 12 | M | — |
| 2 | ✅ **Leave ledger** (done 1 Dec 2026): `leave_balance_transactions`, history on web and phone, opening entries for old balances. | §6.3, §11.2 | M | 1 |
| 3 | ✅ **Employment history** (done 1 Dec 2026): `employment_history` with effective dates and reasons, web and phone. | §4, §11.2 | S | 1 |
| 4 | ✅ **Effective-dated schedules** (done 2 Dec 2026): dated shift for people (job history) and units, dated shift versions with weekday patterns, unpaid breaks. Still open: dated session times and company-default history. | §5.2–5.4 | L | 3 |
| 5 | ✅ **Overnight shifts** (done 2 Dec 2026): work date anchored to the session start, punch windows across midnight, reports, reminders. | §5.3, §9.2 | M | 4 |
| 6 | **NFC attendance**: `nfc_tags` per site, admin registration, phone reading (react-native-nfc-manager), signed rotating payloads, replay protection, tests. | §8.4 | M | decision 8 |
| 7 | ✅ **Reports** (done 1 Dec 2026): daily report of late, early, absent, missing-punch and leave days; Excel and print/PDF; filters by status, leave type, shift, site and employee on the web. Still open: a repeat-missed-punch report. | §9 | M | 4 |
| 8 | **Leave rules**: ✅ minimum service per leave type (done 2 Dec 2026). Still open: probation, company-defined leave year, per-request limits (decisions 3–5). | §6.1, §6.3 | M | 2 |
| 9 | ✅ **Holidays** (done 1 Dec 2026): switch off, automatic yearly import with admin notification. Still open: a curated official source (decision 6). | §5.1 | S | decision 6 |
| 10 | ✅ **Accounts** (done 1–2 Dec 2026): forgot password by email code or HR, staff phone and photo, all staff requests on the web, SMS codes at every sign-in (done 7 Dec 2026). | §2.2, §3.4, §12.1 | M | — |
| 11 | ✅ **Platform monitoring** (done 2 Dec 2026): company sizes, database sizes, push delivery and failed company setups on the platform owner's Monitoring page. | §3.1, §11.1 | M | — |
| 12 | **Tests**: web component tests (Vitest), phone screen tests, committed browser end-to-end tests, load test of the 08:00 check-in peak. | §14 phase 9 | M | — |
| 13 | **Hardening**: per-company database credentials (decision 1), database TLS, OpenAPI file, dependency and container scanning in CI. | §13, rule 13 | M | decision 1 |

## Change log

| Date | Change |
|---|---|
| 2026-12-01 | Audit against the master plan; documentation folder; Docker and deployment files (tested end to end); backup and restore scripts; `platform:owner` command; tests for duplicate punches, server-side IP and provisioning recovery; HR mode in the phone app. |
| 2026-12-01 | Roadmap 1–3: audit log (company and platform), leave ledger, job history, each with API, web, phone and demo, and tests. Work sites from a Google Maps link; the demo company's head office is the KHCOLO office. Fix: nobody is counted absent before their first day. README walkthrough with screenshots. |
| 2026-12-01 | Roadmap 7 and 9, part of 10: daily report, Excel and print/PDF, report filters (status, leave type, shift, site, employee); holidays can be switched off and are imported automatically every year; staff request and withdraw leave on the web. Fix: the work calendar no longer keeps stale holidays and rosters in long-running workers. |
| 2026-12-02 | Roadmap 4, 5, 10 and 11: dated shift changes (people, units, shift sessions), weekday patterns, overnight sessions, unpaid breaks; forgot password (email code or HR); staff phone and photo; missed-punch and overtime requests on the staff web portal; platform Monitoring page with push delivery counts and failed setups. |
| 2026-12-02 | Review fixes: stale documentation corrected; Telegram bot token encrypted at rest; explicit `config/cors.php` (`CORS_ALLOWED_ORIGINS`); minimum-service leave eligibility; `tests/Unit` added so `php artisan test` runs without a path. |
| 2026-12-07 | Clock-in and clock-out only from the installed phone app (checked on the server: app tokens only, browser requests refused with `USE_YOUR_PHONE`). Every sign-in asks for the registered phone number, then a texted code (expiry, resend wait, attempt limits; Android SMS Retriever, iOS one-time-code, web WebOTP autofill). Owner portal users: owner and sub-admin roles, per-permission and per-company access checked on every route, last owner protected, nobody changes their own role. Employee contact details (phone, email, department, position, status) for HR admins and the unit's supervisors only. Location popup before clocking in, with Settings instructions when blocked and a GPS-off prompt; no punch without a GPS reading. Migration `2026_12_07_120000_add_roles_to_super_admins_table`. |
| 2026-12-08 | Clock-in works again from the website and any browser (phone or computer); location and office-network rules still decide. Website sessions that passed the texted code stay confirmed through refresh (each website sign-in is its own trusted "device"). Texts go through PlasGate (`SMS_DRIVER=plasgate`, `PLASGATE_PRIVATE_KEY`, `PLASGATE_SECRET`, `PLASGATE_SENDER`); missing settings keep the check off. The code box accepts only paste or the phone's autofill; typed digits are refused (website and app). |
| 2026-12-08 | Phones and computers are told apart at sign-in (installed app = phone; a browser by its User-Agent). Every sign-in is recorded with its IP address and device (`sign_ins` table; `GET /employees/{id}/sign-ins`, shown on the employee panel to HR and the unit's supervisor). Computers sign in without the texted code but can never clock in: the session keeps its device kind (`dv` claim, `refresh_tokens.device`) and requests from a computer are refused too. Phones get the code (autofill or paste). Tenant migration `2026_12_08_090000_create_sign_ins_table`. |
