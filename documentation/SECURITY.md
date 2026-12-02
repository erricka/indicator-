# Security

How KHCOLO Atten protects companies' data, checked against
[master plan §13](MASTER_PLAN.md#13-security-requirements). Report a vulnerability privately
to the maintainers rather than in a public issue.

## Principles

1. **The server decides.** Role, company, location, IP, punch type and timing are never
   taken from the client as truth (§13, last paragraph).
2. **A company's data lives in its own database**, reached only through a token issued for
   that company.
3. **Least privilege.** Each route names the permissions it needs; supervisors are further
   limited to the units they head.
4. **Keep history.** Attendance changes are audited, requests are never deleted, people are
   deactivated rather than removed.

## Controls (§13 checklist)

| Requirement | Status | How |
|---|---|---|
| Secure JWT authentication | ✅ | RS256 with a 2048-bit key generated on the server (`jwt:keys`), 15-minute access tokens, `iss` and expiry checked, public key at `/.well-known/jwks.json`. The private key never leaves the API's storage volume. |
| Refresh token rotation | ✅ | Random 64-character secrets stored as SHA-256 hashes; rotated on every use; reuse of an old token revokes the whole family (stolen-token detection); logout revokes; password reset revokes all of a person's tokens. |
| Role-based access control | ✅ | `admin`, `supervisor`, `staff` → permission sets (`app/Enums/Role.php`); `permission:` route middleware; platform owner tokens only work on `/central/*` and company tokens never do. |
| Tenant-level database isolation | ✅ | One PostgreSQL database per company; the connection is chosen from the verified token. Test: `test_companies_are_isolated_from_each_other`. |
| API authorisation middleware | ✅ | `auth:api` (JWT guard), `permission:…`, plus scope checks in controllers (`User::manages()`, `canDecide()`). |
| Password hashing | ✅ | bcrypt, 12 rounds. Temporary passwords force a change at next sign-in. |
| Input validation | ✅ | Laravel validation on every write; enums for statuses and modes; company codes restricted to `^[a-z][a-z0-9-]*$` because they become database names. |
| File upload validation | ✅ | Leave and missed-punch attachments: jpg, png, heic, webp or pdf, 8 MB; selfies: images, 4 MB. Stored on a private disk, served only through the API after a permission check. |
| Rate limiting | ✅ | Sign-in 10 / min per address and ID and 60 / min per address; API 240 / min per account. |
| Audit logging | ✅ | Company audit log of every admin and supervisor change (people, structure, schedules, holidays, sites, settings, leave types, roster, announcements, balance adjustments, password resets) with actor, address, and the changed fields before and after; passwords never and secrets masked (`AuditLogTest`). Platform owners' actions go to a separate platform log. Punch changes keep their own audit. Background jobs and company setup add nothing. |
| Secure database connections | 🟡 | In Docker the database is on a private network with no published port. When the database is on another host, set `DB_SSLMODE=require` (or `verify-full`) in the API's environment; the default is `prefer`, which falls back to plain text. |
| SQL injection | ✅ | Eloquent and the query builder with bound parameters throughout; the only raw statements (`CREATE/DROP DATABASE`) use names built from the validated company code. Test: `test_company_codes_must_be_unique_and_safe`. |
| Cross-tenant access | ✅ | Separate databases, company id in the signed token, suspended or expired companies refused on every request. Tests: isolation, `test_suspended_companies_cannot_sign_in_and_existing_tokens_stop_working`, `test_company_users_cannot_use_platform_routes`. |
| Integration secrets | ✅ | The Telegram bot token is encrypted with Laravel's encrypter (`APP_KEY`) in company settings, masked in API responses and in the audit log. Older plain values are read as they are and encrypted on the next save. |
| Device tokens | ✅ | Push tokens stored in the company's own database, tied to the person, removed when the push service reports them gone or the person signs out. On the phone, the session lives in the iOS Keychain / Android Keystore (`expo-secure-store`), optionally behind Face ID or fingerprint. |
| Attendance transaction validation | ✅ | Server-side session windows, geofence distance, GPS accuracy and freshness limits, mock-location refusal, office IP ranges, rotating entrance QR codes, optional selfie, expected-state check against double submission, unique index per session. |
| HTTPS in production | ✅ | Required by the deployment guide (TLS proxy in front of nginx); the phone app is configured with an `https://` API address. |
| Password reset | ✅ | Six-digit email codes stored as bcrypt hashes, valid 15 minutes, five tries, single use, earlier codes voided; the answer is the same whether or not the account exists; asking and trying are rate limited separately; success signs the person out everywhere and is audited as them (`PasswordResetTest`). |
| Profile photos | ✅ | Only jpg, png or webp up to 8 MB; decoded and re-encoded server-side (512 px JPEG), so camera metadata such as GPS is dropped and nothing but an image is stored; unguessable file names under the company's folder (`ProfileTest`). |
| Server-side requests | ✅ | The only outbound request an admin can trigger (resolving a Google Maps link) follows https redirects to Google Maps addresses only, at most three, with a short timeout; anything else is refused before it is fetched (`WorkSiteMapLinkTest`). |
| Other | ✅ | Security headers from nginx (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`); CSV exports escape formula-like cells and Excel exports store text as plain strings, never formulas (tests); sign-in errors do not reveal which part was wrong (test); `APP_DEBUG=false` in production. |

## Known gaps and decisions

| Gap | Risk | Plan |
|---|---|---|
| One database user for all companies | A bug that bypasses the connection switch could reach another company's database. | Per-company PostgreSQL roles (decision 1, roadmap 13). |
| Uploads of all companies share one folder | Access is still checked against the company's own database, but a company's files cannot be exported or removed by folder. | Store under `companies/<code>/…` with the audit-log work. |
| CORS allows any origin unless configured | Tokens are sent as headers, not cookies, so other sites cannot use a visitor's session; still broader than needed. | `config/cors.php` is explicit now: set `CORS_ALLOWED_ORIGINS` to the web app's domain in production. |
| Phone root / jailbreak | A modified phone can fake GPS without the mock flag. | Selfie and QR / IP checks today; signed NFC tags later (decision 8). |
| No automated dependency or container scanning | Known-vulnerable packages could ship. | Add `composer audit`, `npm audit` and image scanning to CI (roadmap 13). |

## Operational practice

- Generate `APP_KEY` and the JWT key pair per environment; never reuse them between staging
  and production. Rotating the JWT key (`php artisan jwt:keys --force`) signs everyone out.
- Keep `.env` files out of version control (they are git-ignored).
- Back up daily and test restores ([deployment guide](../infrastructure/deployment/README.md));
  backups contain personal data and keys, so encrypt them at rest off the server.
- Give the platform owner account a long, unique password; create it with
  `php artisan platform:owner`.
