# KHCOLO Atten — HR-admin web app

React 19 + Vite + Tailwind CSS 4, TanStack Query, React Router. Styled after the
*Sage HR Admin — Attendance Management* design: sidebar with nested **Activities**,
four stat cards, the weekly attendance grid with coloured hour chips and hatched rest days,
and a Light/Dark switch.

![Attendance](docs/screenshots/attendance.png)

## Screens

- **Dashboard** — today's totals, 12-day attendance chart, approvals waiting, who's in / away.
- **Activities** — Attendance grid (filters, day detail, CSV), Leave (approvals, all requests,
  balances), Missed Punch, Overtime, Check-in Control (edit/add/delete punches with a reason,
  audit log, selfie and map links).
- **Company** — Employees (create, rules, sites, reset password, invite QR), Structure tree,
  Work Sites (map preview, IP ranges, printable QR poster), Working Hours (sessions and shifts
  drawn on a day ruler), Roster, Public Holidays (import).
- **Calendar**, **Reports** (monthly summary, exports), **Announcements** (push to phones),
  **Settings**, **My Account**.
- **Platform** (owner only) — companies, sign-up with 3 admin accounts, plan, expiry,
  suspend, admin password reset.

English / ខ្មែរ (Khmer) switch in the top bar; strings are in `src/lib/locales/km.ts`.

Quick search: <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>.

## Run

```bash
npm install
```

```bash
npm run dev
```

The dev server proxies `/api` to `VITE_BACKEND_ORIGIN` (default `http://127.0.0.1:8000`).
For a build served from another origin, set `VITE_API_BASE` (see `.env.example`).

```bash
npm run build
```
