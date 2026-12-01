/**
 * The demo's audit log: records who changed what, like the real API's
 * `audit_logs` (company) and `platform_audit_logs` (platform owner) tables.
 * Write routes are wrapped: a snapshot is taken before the change and compared after it.
 */
import { isoNow } from './clock';
import type { Company, State, Tenant, User } from './model';

export type ChangeEntry = {
  id: number; at: string; actor: { id: number; name: string } | null; action: string;
  subject: { type: string; id: string | null; label: string | null } | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; ip: string | null; tenant_id?: string | null;
};
type Row = { id: number } & Record<string, unknown>;
type Tracked = { type: string; list: (c: Company) => Row[]; label: (r: Row) => string };

const name = (r: Row) => String(r.name ?? r.id);
const TRACKED: [RegExp, Tracked][] = [
  [/^\/employees(?:\/(\d+))?$/, { type: 'employee', list: (c) => c.users as unknown as Row[], label: (u) => `${u.name} (${u.employee_code})` }],
  [/^\/departments(?:\/(\d+))?$/, { type: 'department', list: (c) => c.departments as unknown as Row[], label: name }],
  [/^\/timetables(?:\/(\d+))?$/, { type: 'timetable', list: (c) => c.timetables as unknown as Row[], label: name }],
  [/^\/shifts(?:\/(\d+))?$/, { type: 'shift', list: (c) => c.shifts as unknown as Row[], label: name }],
  [/^\/holidays(?:\/(\d+))?$/, { type: 'holiday', list: (c) => c.holidays as unknown as Row[], label: (h) => `${h.name} · ${h.date}` }],
  [/^\/locations(?:\/(\d+))?$/, { type: 'site', list: (c) => c.sites as unknown as Row[], label: name }],
  [/^\/roster(?:\/(\d+))?$/, { type: 'roster', list: (c) => c.roster as unknown as Row[], label: (o) => `${o.kind} · ${o.start_date} – ${o.end_date}` }],
  [/^\/leave\/types(?:\/(\d+))?$/, { type: 'leave_type', list: (c) => c.leaveTypes as unknown as Row[], label: name }],
  [/^\/corrections\/types(?:\/(\d+))?$/, { type: 'missed_punch_type', list: (c) => c.correctionTypes as unknown as Row[], label: name }],
];
const HIDDEN = new Set(['password', 'must_change_password', 'last_login_at', 'created_at', 'updated_at']);
const MASKED = new Set(['qr', 'qr_secret', 'telegram_bot_token']);

const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
function clean(r: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (HIDDEN.has(k)) continue;
    const key = k === 'qr' ? 'qr_secret' : k;
    out[key] = MASKED.has(k) ? (v ? '••••••' : null) : v;
  }
  return out;
}
function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (HIDDEN.has(k)) continue;
    if (JSON.stringify(before[k]) === JSON.stringify(after[k]) && !MASKED.has(k)) continue;
    if (MASKED.has(k) && before[k] === after[k]) continue;
    const key = k === 'qr' ? 'qr_secret' : k;
    b[key] = MASKED.has(k) ? (before[k] ? '••••••' : null) : before[k] ?? null;
    a[key] = MASKED.has(k) ? (after[k] ? '••••••' : null) : after[k] ?? null;
  }
  return { b, a, changed: Object.keys(a).length > 0 };
}

const ok = (status?: number) => (status ?? 200) < 400;
type Res = { status?: number; json?: unknown };

/** Wraps one company write: returns a function to call with the response, or null if nothing is tracked. */
export function trackCompany(method: string, path: string, body: Record<string, unknown>, c: Company, actor: User): ((res: Res) => void) | null {
  if (method === 'GET') return null;
  c.changes ??= [];
  const push = (e: Omit<ChangeEntry, 'id' | 'at' | 'actor' | 'ip'>) => {
    c.seq += 1;
    c.changes!.unshift({ id: c.seq, at: isoNow(), actor: { id: actor.id, name: actor.name }, ip: '203.0.113.24', ...e });
  };
  const subject = (type: string, id: number | string | null, label: string | null) => ({ type, id: id === null ? null : String(id), label });

  if (method === 'POST' && /^\/employees\/\d+\/reset-password$/.test(path)) {
    const u = c.users.find((x) => x.id === Number(path.split('/')[2]));
    return (res) => ok(res.status) && u && push({ action: 'employee.password_reset', subject: subject('employee', u.id, `${u.name} (${u.employee_code})`), before: null, after: null });
  }
  if (method === 'PUT' && path === '/settings') {
    const before = clone(c.settings) as unknown as Record<string, unknown>;
    return (res) => {
      if (!ok(res.status)) return;
      const after = c.settings as unknown as Record<string, unknown>;
      for (const k of Object.keys(after)) {
        if (JSON.stringify(before[k]) === JSON.stringify(after[k])) continue;
        const masked = MASKED.has(k);
        push({ action: 'setting.updated', subject: subject('setting', k, k), before: { value: masked ? (before[k] ? '••••••' : null) : before[k] ?? null }, after: { value: masked ? (after[k] ? '••••••' : null) : after[k] } });
      }
    };
  }
  if (method === 'POST' && path === '/holidays/import') {
    return (res) => ok(res.status) && push({ action: 'holidays.imported', subject: null, before: null, after: { year: Number(body.year), country_code: 'KH', imported: (res.json as { imported?: number })?.imported ?? 0 } });
  }
  if (method === 'POST' && path === '/notifications/broadcast') {
    return (res) => ok(res.status) && push({ action: 'announcement.sent', subject: null, before: null, after: { title: body.title, body: body.body, department_ids: body.department_ids ?? null, sent_to: (res.json as { sent_to?: number })?.sent_to ?? 0 } });
  }
  for (const [re, t] of TRACKED) {
    const m = re.exec(path);
    if (!m) continue;
    const id = m[1] ? Number(m[1]) : null;
    if (id === null && method === 'POST') {
      const known = new Set(t.list(c).map((r) => r.id));
      return (res) => {
        if (!ok(res.status)) return;
        t.list(c).filter((r) => !known.has(r.id)).forEach((r) => push({ action: `${t.type}.created`, subject: subject(t.type, r.id, t.label(r)), before: null, after: clean(r) }));
      };
    }
    if (id === null) return null;
    const row = t.list(c).find((r) => r.id === id);
    if (!row) return null;
    const before = clone(row);
    return (res) => {
      if (!ok(res.status)) return;
      const now = t.list(c).find((r) => r.id === id);
      if (!now || method === 'DELETE') return push({ action: `${t.type}.deleted`, subject: subject(t.type, id, t.label(before)), before: clean(before), after: null });
      const d = diff(before, now);
      if (d.changed) push({ action: `${t.type}.updated`, subject: subject(t.type, id, t.label(now)), before: d.b, after: d.a });
    };
  }
  return null;
}

/** Wraps one platform-owner write. */
export function trackPlatform(method: string, path: string, state: State): ((res: Res) => void) | null {
  if (method === 'GET') return null;
  state.platformLog ??= [];
  const push = (t: Tenant, action: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null) => {
    state.platformLog!.unshift({ id: state.platformLog!.length + 1, at: isoNow(), actor: { id: state.owner.id, name: state.owner.name }, ip: '203.0.113.24', tenant_id: t.id, action, subject: { type: 'company', id: t.id, label: `${t.name} (${t.code})` }, before, after });
  };
  if (method === 'POST' && path === '/central/tenants') {
    const known = new Set(state.tenants.map((t) => t.id));
    return (res) => {
      if (!ok(res.status)) return;
      const admins = ((res.json as { admins?: { employee_code: string }[] })?.admins ?? []).map((a) => a.employee_code);
      state.tenants.filter((t) => !known.has(t.id)).forEach((t) => push(t, 'company.created', null, { name: t.name, code: t.code, plan: t.plan, max_employees: t.max_employees, max_admins: t.max_admins, expires_at: t.expires_at, admins }));
    };
  }
  const m = /^\/central\/tenants\/([^/]+)(\/[a-z-]+)?$/.exec(path);
  const t = m ? state.tenants.find((x) => x.id === m[1]) : undefined;
  if (!m || !t) return null;
  if (m[2] === '/reset-admin-password') {
    return (res) => {
      const a = (res.json as { admin?: { employee_code: string; name: string } })?.admin;
      if (ok(res.status) && a) push(t, 'company.admin_password_reset', null, { employee_code: a.employee_code, name: a.name });
    };
  }
  const before = clone(t) as unknown as Record<string, unknown>;
  return (res) => {
    if (!ok(res.status)) return;
    const d = diff(before, t as unknown as Record<string, unknown>);
    if (d.changed) push(t, 'company.updated', d.b, d.a);
  };
}

/** `GET /audit-log` and `GET /central/audit-log`: filters and paging like the real API. */
export function listChanges(rows: ChangeEntry[], q: URLSearchParams) {
  const action = q.get('action') ?? '';
  const search = (q.get('search') ?? '').toLowerCase();
  const from = q.get('from');
  const to = q.get('to');
  const type = q.get('type');
  const subjectId = q.get('subject_id');
  const tenant = q.get('tenant_id');
  const out = rows.filter((e) =>
    (!action || e.action.startsWith(action)) && (!type || e.subject?.type === type) && (!subjectId || e.subject?.id === subjectId) &&
    (!tenant || e.tenant_id === tenant) && (!from || e.at.slice(0, 10) >= from) && (!to || e.at.slice(0, 10) <= to) &&
    (!search || (e.subject?.label ?? '').toLowerCase().includes(search) || (e.actor?.name ?? '').toLowerCase().includes(search)),
  );
  const per = Math.min(100, Number(q.get('per_page') ?? 50));
  const page = Math.max(1, Number(q.get('page') ?? 1));
  return { data: out.slice((page - 1) * per, page * per), meta: { total: out.length, current_page: page, last_page: Math.max(1, Math.ceil(out.length / per)) } };
}

