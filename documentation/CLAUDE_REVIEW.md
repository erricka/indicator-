# Claude Code review of KHCOLO Attendance

Start in the repository root. Review the current code, run the available checks, and return findings for the maintainer. Keep implementation changes for a separate request. The review is complete when every discovered feature has a result and supporting evidence.

## Establish coverage

Read the root and component READMEs, applicable AGENTS.md and CLAUDE.md files, and the feature documentation. Compare the documented behavior with the Laravel routes and scheduled commands, React pages and actions, Expo screens, and demo entry points. Include documented features with missing implementations and implemented features missing from the docs.

Create one checklist row per independently verifiable behavior. Record the feature, role, client or platform, expected outcome, observed outcome, evidence, and status. Expand the journeys below as the inventory requires.

## Run the baseline

Use disposable local databases and accounts. Follow backend/README.md for PostgreSQL setup, including the central test database and tenant template. The backend suite creates and drops tenant databases.

| Working directory | Checks |
| --- | --- |
| backend | Run `composer install`, `php artisan route:list`, and `php artisan test --compact`. Record failures and skips. |
| web | Run `npm ci` and `npm run build`. Launch the portal and sign in against the local Laravel API. |
| mobile | Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test -- --runInBand`, and `npm run doctor`. Record available devices and platforms. |
| Repository root | Run `bash demo/build.sh`. Serve `demo/dist` and exercise both clients from the root and from a subfolder. |
| infrastructure/docker | Follow the documented Compose setup. Verify portal-to-API connectivity and that a test record survives a normal restart. |

## Exercise the workflows

Use two companies, two departments within one company, and accounts for all four roles. Check changes through the real API and reload the affected client to confirm persistence. Record demo and native-device observations separately.

| Area | Evidence to collect |
| --- | --- |
| Company and account lifecycle | Provision a company, complete first admin sign-in, update settings, check monitoring, and exercise suspension and reactivation. Verify password reset, session refresh, and logout. |
| Company setup | Save departments, employees, job changes, work sites, map links, QR posters, timetables, shifts, rosters, and holidays. Confirm downstream staff views reflect the changes. |
| Attendance | Complete a shift on mobile and reconcile the punches and hours across staff history, supervisor view, and report. Cover duplicate submission, location outside the site, overnight shifts, and an admin correction with its reason and audit entry. |
| Leave, missed punches, and overtime | Submit, approve, and reject each request type through supported clients. Verify balances, corrected hours, histories, and reports. Confirm repeated approval has only one effect. |
| Access scope | Use the README role table and ordinary signed-in workflows to verify staff self-service, supervisor department scope, admin company scope, and owner operations. Include reports and exports. |
| Reports and communication | Compare daily and monthly totals and exported rows to known punches and requests. Verify filters, dashboard, calendar, announcements, notifications, and audit history. |
| Background work | Exercise leave rollover at a year boundary and attendance reminders against eligible and ineligible test records. Record job execution and observable effects separately, including any unavailable delivery service. |
| Mobile and localization | Exercise QR scanning, location permission granted and denied, biometric sign-in where supported, notifications, and session persistence after restart. Complete a staff journey in Khmer and an admin journey in English. Check labels, dates, and errors. |

## Report to the maintainer

Lead with the highest-impact findings and the counts of Passed, Failed, and Unverified checklist rows. For each defect, give the affected role and client, minimal reproduction steps, expected and observed behavior, user impact, and relevant file and line when known.

Attach the full checklist and the commands actually run with their results. Mark a workflow Passed when a relevant test or observed interaction demonstrates its expected outcome. Use Failed for an observed mismatch. Use Unverified when evidence is missing, and give the blocker and the smallest remaining check. Continue independent checks when one environment or device is unavailable.
