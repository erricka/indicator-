import { addDays, hm, isoAt, isoNow, minOf, monthEnd, range, timeOf, today, toMin } from './clock';
import { jobStart, jobsOf, trackJob } from './jobs';
import { listChanges, trackCompany, trackPlatform } from './changes';
import {
  approverFor, balances, classify, countDays, dayInfo, descendants, fail, HttpError, invalid, isAdmin, managedDepartmentIds, manages, monthly,
  currentWorkDay, endMin, nextAction, nextId, notify, overnight, sessionMinute, personRef, PRESENT, shiftFor, timetablesOf, visibleUsers, workedMinutes, type DayRow,
  sheet,
} from './domain';
import type { Company, Correction, Leave, Overtime, Role, State, Tenant, User } from './model';
import { PERMISSIONS } from './model';
import { blankCompany, holidaysFor } from './seed';
import { xlsx } from './xlsx';

type Body = Record<string, unknown>;
type Ctx = { state: State; q: URLSearchParams; body: Body; p: string[]; actor: User; c: Company; tenant: Tenant; can: (...x: string[]) => boolean };
type CentralCtx = { state: State; q: URLSearchParams; body: Body; p: string[] };
type Result = { status?: number; json?: unknown; text?: string; bytes?: Uint8Array; headers?: Record<string, string> };

const ok = (json: unknown, status = 200): Result => ({ json, status });
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const num = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
const required = (b: Body, ...fields: string[]) => fields.forEach((f) => (b[f] === undefined || b[f] === null || b[f] === '') && invalid(f, `The ${f.replace(/_/g, ' ')} field is required.`));

/* ------------------------------------------------------------ resources */
function userResource(c: Company, u: User, withSites = false) {
  const dept = c.departments.find((d) => d.id === u.department_id);
  return {
    id: u.id, employee_code: u.employee_code, name: u.name, email: u.email, phone: u.phone, role: u.role, permissions: PERMISSIONS[u.role],
    department: dept ? { id: dept.id, name: dept.name } : null, department_id: u.department_id, position: u.position, shift_id: u.shift_id,
    hire_date: u.hire_date, status: u.status, language: u.language, attendance_rules: u.attendance_rules, avatar_url: u.photo ?? null,
    must_change_password: u.must_change_password, last_login_at: u.last_login_at, ...(withSites ? { location_ids: u.location_ids } : {}),
  };
}
const tenantResource = (t: Tenant) => ({ ...t, expired: !!t.expires_at && t.expires_at < today() });
function people(c: Company, r: { user_id: number; approver_id: number | null; decided_by: number | null; status: string; decided_at: string | null; response_note: string | null; created_at: string }) {
  const u = c.users.find((x) => x.id === r.user_id);
  const ap = c.users.find((x) => x.id === r.approver_id);
  const dec = c.users.find((x) => x.id === r.decided_by);
  return {
    user: u ? { id: u.id, name: u.name, employee_code: u.employee_code, position: u.position } : null, approver: ap ? { id: ap.id, name: ap.name } : null,
    decided_by: dec ? { id: dec.id, name: dec.name } : null, status: r.status, decided_at: r.decided_at, response_note: r.response_note, created_at: r.created_at,
  };
}
function leaveRes(c: Company, l: Leave) {
  const t = c.leaveTypes.find((x) => x.id === l.leave_type_id)!;
  return { id: l.id, type: { id: t.id, name: t.name, code: t.code, color: t.color }, start_date: l.start_date, end_date: l.end_date, part: l.part, start_time: l.start_time, end_time: l.end_time, days: l.days, reason: l.reason, has_attachment: l.has_attachment, ...people(c, l) };
}
function correctionRes(c: Company, r: Correction) {
  const t = c.correctionTypes.find((x) => x.id === r.correction_type_id);
  return { id: r.id, work_date: r.work_date, session: c.timetables.find((x) => x.id === r.timetable_id)?.name ?? null, timetable_id: r.timetable_id, punch_type: r.punch_type, requested_time: r.requested_time, type: t ? { id: t.id, name: t.name, code: t.code } : null, reason: r.reason, has_attachment: r.has_attachment, punch_id: r.punch_id, ...people(c, r) };
}
const overtimeRes = (c: Company, r: Overtime) => ({ id: r.id, work_date: r.work_date, start_time: r.start_time, end_time: r.end_time, minutes: r.minutes, reason: r.reason, ...people(c, r) });

function deptRes(c: Company) {
  return c.departments.map((d) => {
    const head = c.users.find((u) => u.id === d.head_user_id);
    return { id: d.id, name: d.name, code: d.code, kind: d.kind, parent_id: d.parent_id, head: head ? { id: head.id, name: head.name, employee_code: head.employee_code } : null, default_shift_id: d.default_shift_id, members_count: c.users.filter((u) => u.department_id === d.id && u.status === 'active').length, location_ids: d.location_ids };
  });
}
const shiftRes = (c: Company) => c.shifts.map((s) => ({ ...s, weekdays: s.weekdays ?? null, versions: [], timetables: timetablesOf(c, s).map((t) => ({ break_minutes: 0, ...t })) })).sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name));
const siteRes = (c: Company) => c.sites.map(({ qr: _qr, ...s }) => s).sort((a, b) => a.name.localeCompare(b.name));

/* ---------------------------------------------------------- attendance */
function todayPayload(c: Company, u: User) {
  const { date, day, punches, nowMin } = currentWorkDay(c, u);
  const nx = nextAction(day, punches, nowMin);
  const sum = (p?: (typeof punches)[number]) => (p ? { id: p.id, type: p.type, at: p.at, status: p.status, offset_minutes: p.offset_minutes, mode: p.mode, source: p.source, verified_by: p.verified_by, location: p.location_id, distance_meters: p.distance_meters } : null);
  const sites = u.location_ids.length ? c.sites.filter((s) => u.location_ids.includes(s.id)) : c.departments.find((d) => d.id === u.department_id)?.location_ids.length ? c.sites.filter((s) => c.departments.find((d) => d.id === u.department_id)!.location_ids.includes(s.id)) : c.sites;
  const rules = u.attendance_rules as { allowed_modes?: string[] | null; require_selfie?: boolean | null };
  return {
    date, working: day.working, reason: day.reason, holiday: day.holiday, shift: day.shift ? { id: day.shift.id, name: day.shift.name } : null,
    sessions: day.timetables.map((t) => ({ timetable_id: t.id, name: t.name, start: t.start_time.slice(0, 5), end: t.end_time.slice(0, 5), overnight: overnight(t), in: sum(punches.find((p) => p.timetable_id === t.id && p.type === 'in')), out: sum(punches.find((p) => p.timetable_id === t.id && p.type === 'out')) })),
    extra_punches: punches.filter((p) => p.timetable_id === null).map(sum),
    next: nx ? { type: nx.type, timetable_id: nx.timetable?.id ?? null, label: `${nx.type === 'in' ? 'Clock In' : 'Clock Out'}${nx.timetable ? ` · ${nx.timetable.name}` : ''}`, open: nx.open, opens_at: nx.opensAt !== null ? isoAt(date, nx.opensAt) : null, closes_at: nx.closesAt !== null ? isoAt(date, nx.closesAt) : null, scheduled_at: nx.scheduledAt !== null ? isoAt(date, nx.scheduledAt) : null } : null,
    worked_minutes: workedMinutes(punches, true, day.timetables),
    rules: { verification: c.settings.checkin_verification, allowed_modes: rules.allowed_modes ?? c.settings.allowed_modes, require_selfie: rules.require_selfie ?? c.settings.require_selfie, max_gps_accuracy_meters: c.settings.max_gps_accuracy_meters },
    locations: sites.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, address: s.address, kind: s.kind, latitude: s.latitude, longitude: s.longitude, radius_meters: s.radius_meters, polygon: s.polygon })),
    server_time: isoNow(), timezone: 'Asia/Phnom_Penh',
  };
}

function distance(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function punch(x: Ctx) {
  const { c, actor: u, body } = x;
  const { date, day, punches: done, nowMin } = currentWorkDay(c, u);
  const nx = nextAction(day, done, nowMin);
  if (!nx) fail(422, 'NOTHING_TO_PUNCH', 'You have finished all your sessions for today.');
  if (!nx!.open) fail(422, 'NOT_OPEN_YET', `${nx!.timetable?.name ?? 'Check-in'} opens at ${hm(nx!.opensAt!)}.`);
  const mode = (str(body.mode) || 'office') as 'office' | 'remote' | 'field';
  const t = todayPayload(c, u);
  if (!t.rules.allowed_modes.includes(mode)) fail(422, 'MODE_NOT_ALLOWED', `${mode[0].toUpperCase()}${mode.slice(1)} check-in is not allowed for you.`);
  if (String(body.mocked) === 'true' || String(body.mocked) === '1') fail(422, 'MOCK_LOCATION', 'A fake-location app is on. Turn it off to check in.');
  if (t.rules.require_selfie && !body.selfie) fail(422, 'SELFIE_REQUIRED', 'Take a selfie to check in.');
  const lat = num(body.latitude);
  const lng = num(body.longitude);
  let verified = 'ip';
  let siteId: number | null = t.locations[0]?.id ?? null;
  let dist: number | null = null;
  if (mode === 'office' && lat !== null && lng !== null && t.locations.length) {
    const ranked = t.locations.map((s) => ({ s, d: distance({ latitude: lat, longitude: lng }, { latitude: s.latitude!, longitude: s.longitude! }) })).sort((a, b) => a.d - b.d);
    siteId = ranked[0].s.id;
    dist = Math.round(ranked[0].d);
    if (ranked[0].d <= ranked[0].s.radius_meters + Math.min(num(body.accuracy) ?? 0, 30)) verified = 'gps';
    else if (c.settings.checkin_verification === 'gps') fail(422, 'OUTSIDE_AREA', `You are ${dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${dist} m`} from ${ranked[0].s.name}. Move inside the area to check in.`);
  } else if (mode !== 'office') verified = 'gps';
  let status = 'normal';
  let offset = 0;
  if (!day.working) status = 'rest_day';
  else if (nx!.timetable) {
    const tt = nx!.timetable;
    offset = Math.round(nx!.type === 'in' ? nowMin - toMin(tt.start_time) : nowMin - toMin(tt.end_time) - (overnight(tt) ? 1440 : 0));
    status = nx!.type === 'in' ? (offset > tt.late_grace_minutes ? 'late' : 'normal') : offset < 0 ? 'early' : 'normal';
  }
  const p = {
    id: nextId(c), user_id: u.id, work_date: date, timetable_id: nx!.timetable?.id ?? null, type: nx!.type, at: isoNow(), status, offset_minutes: offset, mode, source: 'app',
    verified_by: verified, latitude: lat, longitude: lng, accuracy: num(body.accuracy), ip: '203.0.113.24', location_id: mode === 'office' ? siteId : null, distance_meters: dist, has_selfie: !!body.selfie, note: null,
  };
  c.punches.push(p);
  return ok({ punch: { id: p.id, type: p.type, at: p.at, status, offset_minutes: offset, session: nx!.timetable?.name ?? null, location: c.sites.find((s) => s.id === p.location_id)?.name ?? null, verified_by: verified }, today: todayPayload(c, u) }, 201);
}

/* -------------------------------------------------------------- requests */
type Req = Leave | Correction | Overtime;
function scoped<T extends Req>(x: Ctx, rows: T[]) {
  const scope = x.q.get('scope') ?? 'mine';
  let out: T[];
  if (scope === 'approvals') {
    const ids = managedDepartmentIds(x.c, x.actor);
    out = rows.filter((r) => r.status === 'pending' && (isAdmin(x.actor) || r.approver_id === x.actor.id || (r.user_id !== x.actor.id && ids.includes(x.c.users.find((u) => u.id === r.user_id)?.department_id ?? -1))));
  } else if (scope === 'team') {
    const ids = managedDepartmentIds(x.c, x.actor);
    out = isAdmin(x.actor) ? rows : rows.filter((r) => ids.includes(x.c.users.find((u) => u.id === r.user_id)?.department_id ?? -1));
  } else out = rows.filter((r) => r.user_id === x.actor.id);
  const status = x.q.get('status');
  if (status) out = out.filter((r) => status.split(',').includes(r.status));
  const uid = num(x.q.get('user_id'));
  if (uid) out = out.filter((r) => r.user_id === uid);
  return [...out].sort((a, b) => b.id - a.id);
}
function page<T>(x: Ctx, rows: T[], map: (r: T) => unknown) {
  const per = Math.min(100, Number(x.q.get('per_page') ?? 30));
  const pg = Math.max(1, Number(x.q.get('page') ?? 1));
  return ok({ data: rows.slice((pg - 1) * per, pg * per).map(map), meta: { total: rows.length, current_page: pg, last_page: Math.max(1, Math.ceil(rows.length / per)) } });
}
function canDecide(x: Ctx, r: Req) {
  const owner = x.c.users.find((u) => u.id === r.user_id)!;
  if (owner.id === x.actor.id && !isAdmin(x.actor)) return false;
  return isAdmin(x.actor) || r.approver_id === x.actor.id || manages(x.c, x.actor, owner);
}
const SCREEN = { leave: 'leave', corrections: 'corrections', overtime: 'overtime' } as const;
function submitted(x: Ctx, kind: keyof typeof SCREEN, r: Req, summary: string) {
  const ap = approverFor(x.c, x.actor);
  r.approver_id = ap?.id ?? null;
  const to = ap ? [ap.id] : x.c.users.filter((u) => isAdmin(u) && u.status === 'active' && u.id !== x.actor.id).map((u) => u.id);
  const title = { leave: 'New leave request', corrections: 'Missed punch to review', overtime: 'Overtime request' }[kind];
  notify(x.c, to, `${kind}.submitted`, title, `${x.actor.name}: ${summary}`, SCREEN[kind]);
}
function decide(x: Ctx, kind: keyof typeof SCREEN, r: Req | undefined, approve: boolean, summary: (r: Req) => string, onApprove?: (r: Req) => void) {
  if (!r) fail(404, 'not_found', 'Request not found.');
  if (r!.status !== 'pending') fail(409, 'ALREADY_DECIDED', 'This request has already been decided.');
  if (!canDecide(x, r!)) fail(403, 'FORBIDDEN', 'You cannot decide this request.');
  const note = str(x.body.note) || null;
  Object.assign(r!, { status: approve ? 'approved' : 'rejected', decided_by: x.actor.id, decided_at: isoNow(), response_note: note });
  if (approve) onApprove?.(r!);
  const label = { leave: 'Leave', corrections: 'Missed punch', overtime: 'Overtime' }[kind];
  notify(x.c, [r!.user_id], `${kind}.${approve ? 'approved' : 'rejected'}`, `${label} ${approve ? 'approved' : 'rejected'}`, note ? `${x.actor.name}: ${note}` : `${x.actor.name} ${approve ? 'approved' : 'rejected'} your ${summary(r!)}.`, SCREEN[kind]);
}
function cancel(x: Ctx, r: Req | undefined) {
  if (!r) fail(404, 'not_found', 'Request not found.');
  const mine = r!.user_id === x.actor.id;
  if (r!.status === 'pending' && (mine || isAdmin(x.actor))) return Object.assign(r!, { status: 'cancelled', decided_by: x.actor.id, decided_at: isoNow() });
  if (r!.status === 'approved' && x.can('leave.manage')) return Object.assign(r!, { status: 'cancelled', decided_by: x.actor.id, decided_at: isoNow() });
  return fail(403, 'FORBIDDEN', 'Only pending requests can be cancelled.');
}
const leaveSummary = (c: Company) => (r: Req) => {
  const l = r as Leave;
  const t = c.leaveTypes.find((x) => x.id === l.leave_type_id)!;
  return `${t.name.toLowerCase()} ${l.start_date === l.end_date ? l.start_date : `${l.start_date} – ${l.end_date}`}`;
};

/* ---------------------------------------------------------------- reports */
function reportPeople(x: Ctx) {
  let users = visibleUsers(x.c, x.actor, x.can('reports.department')).filter((u) => u.status === 'active');
  const dep = num(x.q.get('department_id'));
  if (dep) {
    const ids = descendants(x.c, [dep]);
    users = users.filter((u) => u.department_id !== null && ids.includes(u.department_id));
  }
  const site = num(x.q.get('location_id'));
  if (site) users = users.filter((u) => u.location_ids.includes(site) || x.c.departments.find((d) => d.id === u.department_id)?.location_ids.includes(site));
  const uid = num(x.q.get('user_id'));
  if (uid) users = users.filter((u) => u.id === uid);
  const shift = num(x.q.get('shift_id'));
  if (shift) users = users.filter((u) => shiftFor(x.c, u)?.id === shift);
  const s = str(x.q.get('search')).toLowerCase();
  if (s) users = users.filter((u) => u.name.toLowerCase().includes(s) || u.employee_code.toLowerCase().includes(s));
  return [...users].sort((a, b) => a.name.localeCompare(b.name));
}

/* Report filters, as in the API's ReportService. */
const ISSUES = ['late', 'early', 'absent', 'missing', 'leave', 'present', 'rest_day_work'];
function issues(x: Ctx) {
  const list = str(x.q.get('status')).split(',').filter(Boolean);
  if (list.some((i) => !ISSUES.includes(i))) fail(422, 'BAD_FILTER', 'Unknown status filter.');
  return list;
}
const leaveCode = (x: Ctx) => { const id = num(x.q.get('leave_type_id')); return id ? (x.c.leaveTypes.find((t) => t.id === id)?.code ?? '-') : null; };
const dayMatches = (d: DayRow, list: string[]) => list.some((i) => ({
  late: d.late_count > 0, early: d.early_count > 0, absent: d.status === 'absent', missing: d.missing_punches > 0 || d.status === 'incomplete',
  leave: d.leave !== null, present: PRESENT.includes(d.status), rest_day_work: d.status === 'rest_day_work',
})[i]);
type MonthRow = ReturnType<typeof monthly>;
const monthMatches = (r: MonthRow, list: string[]) => list.some((i) => ({
  late: r.late_count > 0, early: r.early_count > 0, absent: r.absent_days > 0, missing: r.missing_punches > 0, leave: r.leave_days > 0, present: r.present_days > 0,
} as Record<string, boolean>)[i]);
function monthlyRows(x: Ctx, month: string) {
  const list = issues(x);
  const code = leaveCode(x);
  return reportPeople(x).map((u) => monthly(x.c, u, month))
    .filter((r) => (!list.length || monthMatches(r, list)) && (code === null || (r.leave_by_type[code] ?? 0) > 0));
}
function reportRange(x: Ctx) {
  const from = x.q.get('from') ?? `${today().slice(0, 7)}-01`;
  const to = x.q.get('to') ?? today();
  if (to < from || range(from, to).length > 63) fail(422, 'BAD_RANGE', 'Choose at most two months.');
  return [from, to] as const;
}
/** Working days (or the days matching the issue filter) per person, for the daily report. */
function dailyRows(x: Ctx, from: string, to: string, list: string[]) {
  const code = leaveCode(x);
  const users = reportPeople(x);
  return range(from, to).flatMap((d) => users.map((u) => ({ u, r: classify(x.c, u, d) })))
    .filter(({ r }) => (list.length ? dayMatches(r, list) : !['weekend', 'holiday', 'day_off', 'not_started', 'upcoming'].includes(r.status)) && (code === null || r.leave?.code === code));
}
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
function csv(lines: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    let s = v === null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + lines.map((l) => l.map(cell).join(',')).join('\n') + '\n';
}

/* ---------------------------------------------------------------- routes */
type Route = [string, RegExp, (x: Ctx) => Result];
const R = (method: string, path: string, h: (x: Ctx) => Result): Route => [method, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), h];
const need = (x: Ctx, ...perms: string[]) => (x.can(...perms) ? undefined : fail(403, 'FORBIDDEN', 'You do not have permission to do that.'));
const find = <T extends { id: number }>(rows: T[], id: string) => rows.find((r) => r.id === Number(id)) ?? fail(404, 'not_found', 'Not found.');

const tenantRoutes: Route[] = [
  R('GET', '/attendance/today', (x) => ok({ data: todayPayload(x.c, x.actor) })),
  R('POST', '/attendance/punch', punch),
  R('GET', '/attendance/history', (x) => {
    const month = x.q.get('month') ?? today().slice(0, 7);
    return ok({ data: range(`${month}-01`, monthEnd(month)).map((d) => classify(x.c, x.actor, d)), summary: monthly(x.c, x.actor, month) });
  }),
  R('GET', '/calendar', (x) => {
    const month = x.q.get('month') ?? today().slice(0, 7);
    return ok({ data: range(`${month}-01`, monthEnd(month)).map((d) => { const i = dayInfo(x.c, x.actor, d); return { date: d, working: i.working, reason: i.reason, holiday: i.holiday, shift: i.shift ? { name: i.shift.name, sessions: i.timetables.map((t) => ({ name: t.name, start: t.start_time.slice(0, 5), end: t.end_time.slice(0, 5) })) } : null }; }) });
  }),

  R('GET', '/leave/types', (x) => ok({ data: [...x.c.leaveTypes].sort((a, b) => a.position - b.position) })),
  R('POST', '/leave/types', (x) => (need(x, 'leave.manage'), required(x.body, 'name', 'code', 'days_per_year'), x.c.leaveTypes.push({ id: nextId(x.c), name: str(x.body.name), code: str(x.body.code), days_per_year: Number(x.body.days_per_year), is_paid: x.body.is_paid !== false, requires_attachment: !!x.body.requires_attachment, min_service_months: Number(x.body.min_service_months) || 0, color: str(x.body.color) || '#8B5CF6', active: x.body.active !== false, position: x.c.leaveTypes.length }), ok({ data: x.c.leaveTypes.at(-1) }, 201))),
  R('PATCH', '/leave/types/:id', (x) => (need(x, 'leave.manage'), ok({ data: Object.assign(find(x.c.leaveTypes, x.p[0]), x.body, x.body.days_per_year !== undefined ? { days_per_year: Number(x.body.days_per_year) } : {}) }))),
  R('GET', '/leave/balances', (x) => {
    const uid = num(x.q.get('user_id'));
    const u = uid ? find(x.c.users, String(uid)) : x.actor;
    if (u.id !== x.actor.id && !manages(x.c, x.actor, u)) fail(403, 'FORBIDDEN', 'Not allowed.');
    return ok({ data: balances(x.c, u) });
  }),
  R('PATCH', '/leave/balances/:id', (x) => {
    need(x, 'leave.manage');
    required(x.body, 'entitled_days', 'reason');
    const id = Number(x.p[0]);
    const u = find(x.c.users, String(Math.floor(id / 1000)));
    const b = balances(x.c, u).find((r) => r.balance_id === id) ?? fail(404, 'not_found', 'Not found.');
    const next = Number(x.body.entitled_days);
    x.c.entitlements[`${u.id}:${b.leave_type_id}:${b.period_start}`] = next;
    if (next !== b.entitled) {
      // The ledger row and the audit entry are the same record in the demo.
      x.c.changes ??= [];
      x.c.seq += 1;
      x.c.changes.unshift({
        id: x.c.seq, at: isoNow(), actor: { id: x.actor.id, name: x.actor.name }, ip: '203.0.113.24', action: 'leave_balance.adjusted',
        subject: { type: 'leave_balance', id: String(id), label: `${u.name} · ${b.name} ${b.period_start}` },
        before: { entitled_days: b.entitled }, after: { entitled_days: next, reason: str(x.body.reason) },
      });
    }
    return ok({ data: { ...b, entitled: next, entitled_days: next, remaining: Math.round((next - b.used) * 100) / 100 } });
  }),
  R('GET', '/leave/balances/:id/history', (x) => {
    const id = Number(x.p[0]);
    const u = find(x.c.users, String(Math.floor(id / 1000)));
    if (u.id !== x.actor.id && !manages(x.c, x.actor, u) && !x.can('leave.manage')) fail(403, 'FORBIDDEN', 'Not allowed.');
    const b = balances(x.c, u).find((r) => r.balance_id === id) ?? fail(404, 'not_found', 'Not found.');
    const type = x.c.leaveTypes.find((t) => t.id === b.leave_type_id)!;
    const person = (pid: number | null) => { const p = pid ? x.c.users.find((v) => v.id === pid) : undefined; return p ? { id: p.id, name: p.name } : null; };
    type Row = { at: string; kind: string; days: number; reason: string | null; actor: { id: number; name: string } | null; request: { id: number; start_date: string; end_date: string; part: string } | null };
    const rows: Row[] = [{ at: `${b.period_start}T00:05:00+07:00`, kind: 'grant', days: type.days_per_year, reason: null, actor: null, request: null }];
    (x.c.changes ?? []).filter((e) => e.action === 'leave_balance.adjusted' && e.subject?.id === String(id)).forEach((e) => rows.push({
      at: e.at, kind: 'adjustment', days: Number(e.after?.entitled_days) - Number(e.before?.entitled_days), reason: str(e.after?.reason) || null, actor: e.actor, request: null,
    }));
    x.c.leaves.filter((l) => l.user_id === u.id && l.leave_type_id === b.leave_type_id && l.status === 'approved' && l.start_date >= b.period_start && l.start_date <= b.period_end).forEach((l) => rows.push({
      at: l.decided_at ?? l.created_at, kind: 'use', days: -l.days, reason: null, actor: person(l.decided_by), request: { id: l.id, start_date: l.start_date, end_date: l.end_date, part: l.part },
    }));
    rows.sort((a, c) => a.at.localeCompare(c.at));
    let left = 0;
    const transactions = rows.map((r, i) => ({ id: i + 1, ...r, remaining_after: (left = Math.round((left + r.days) * 100) / 100) }));
    return ok({ data: { id, leave_type: { id: type.id, name: type.name, color: type.color }, period_start: b.period_start, period_end: b.period_end, entitled: b.entitled, used: b.used, transactions } });
  }),
  R('GET', '/leave/approver', (x) => { const a = approverFor(x.c, x.actor); return ok({ data: a ? { id: a.id, name: a.name, position: a.position } : null }); }),
  R('GET', '/leave/requests', (x) => page(x, scoped(x, x.c.leaves), (r) => leaveRes(x.c, r))),
  R('POST', '/leave/requests', (x) => {
    const b = x.body;
    required(b, 'leave_type_id', 'start_date', 'end_date', 'reason');
    const type = find(x.c.leaveTypes, str(b.leave_type_id));
    const part = (str(b.part) || 'full') as Leave['part'];
    const start = str(b.start_date);
    const end = part === 'full' ? str(b.end_date) : start;
    if (end < start) invalid('end_date', 'The end date must be on or after the start date.');
    if (part === 'time') required(b, 'start_time', 'end_time');
    if (type.requires_attachment && !b.attachment) fail(422, 'ATTACHMENT_REQUIRED', `${type.name} needs a document.`);
    const days = countDays(x.c, x.actor, start, end, part, str(b.start_time) || null, str(b.end_time) || null);
    if (days <= 0) fail(422, 'NO_WORKING_DAYS', 'Those dates are weekends or holidays — no leave is needed.');
    if (x.c.leaves.some((l) => l.user_id === x.actor.id && ['pending', 'approved'].includes(l.status) && l.start_date <= end && l.end_date >= start && (l.part === 'full' || part === 'full' || l.part === part))) fail(409, 'OVERLAPPING_LEAVE', 'You already have leave on those dates.');
    const bal = balances(x.c, x.actor).find((r) => r.leave_type_id === type.id)!;
    if (days > bal.remaining - bal.pending) fail(422, 'INSUFFICIENT_LEAVE', `You have ${Math.max(0, bal.remaining - bal.pending)} days of ${type.name.toLowerCase()} left.`);
    const l: Leave = { id: nextId(x.c), user_id: x.actor.id, leave_type_id: type.id, start_date: start, end_date: end, part, start_time: part === 'time' ? str(b.start_time) : null, end_time: part === 'time' ? str(b.end_time) : null, days, reason: str(b.reason), has_attachment: !!b.attachment, status: 'pending', approver_id: null, decided_by: null, decided_at: null, response_note: null, created_at: isoNow() };
    x.c.leaves.push(l);
    submitted(x, 'leave', l, `${type.name.toLowerCase()}, ${days} ${days === 1 ? 'day' : 'days'}`);
    return ok({ data: leaveRes(x.c, l) }, 201);
  }),
  R('POST', '/leave/requests/:id/approve', (x) => (need(x, 'requests.approve'), decide(x, 'leave', x.c.leaves.find((l) => l.id === Number(x.p[0])), true, leaveSummary(x.c)), ok({ data: leaveRes(x.c, find(x.c.leaves, x.p[0])) }))),
  R('POST', '/leave/requests/:id/reject', (x) => (need(x, 'requests.approve'), decide(x, 'leave', x.c.leaves.find((l) => l.id === Number(x.p[0])), false, leaveSummary(x.c)), ok({ data: leaveRes(x.c, find(x.c.leaves, x.p[0])) }))),
  R('POST', '/leave/requests/:id/cancel', (x) => (cancel(x, x.c.leaves.find((l) => l.id === Number(x.p[0]))), ok({ data: leaveRes(x.c, find(x.c.leaves, x.p[0])) }))),
  R('GET', '/leave/requests/:id/attachment', () => fail(404, 'not_found', 'Attachments are not stored in the demo.')),

  R('GET', '/corrections/types', (x) => ok({ data: x.c.correctionTypes })),
  R('POST', '/corrections/types', (x) => (need(x, 'leave.manage'), x.c.correctionTypes.push({ id: nextId(x.c), name: str(x.body.name), code: str(x.body.code), requires_attachment: !!x.body.requires_attachment, active: x.body.active !== false }), ok({ data: x.c.correctionTypes.at(-1) }, 201))),
  R('PATCH', '/corrections/types/:id', (x) => (need(x, 'leave.manage'), ok({ data: Object.assign(find(x.c.correctionTypes, x.p[0]), x.body) }))),
  R('GET', '/corrections', (x) => page(x, scoped(x, x.c.corrections), (r) => correctionRes(x.c, r))),
  R('POST', '/corrections', (x) => {
    const b = x.body;
    required(b, 'work_date', 'punch_type', 'requested_time', 'reason');
    const date = str(b.work_date);
    if (date > today()) fail(422, 'INVALID_DATE', 'You can only fix days that have already started.');
    if (date < addDays(today(), -31)) fail(422, 'TOO_OLD', 'That day is too far back. Ask HR to edit it.');
    const type = b.correction_type_id ? find(x.c.correctionTypes, str(b.correction_type_id)) : null;
    if (type?.requires_attachment && !b.photo) fail(422, 'ATTACHMENT_REQUIRED', `${type.name} needs a photo.`);
    const r: Correction = { id: nextId(x.c), user_id: x.actor.id, work_date: date, timetable_id: num(b.timetable_id), punch_type: str(b.punch_type) as 'in' | 'out', requested_time: str(b.requested_time).slice(0, 5), correction_type_id: type?.id ?? null, reason: str(b.reason), has_attachment: !!b.photo, punch_id: null, status: 'pending', approver_id: null, decided_by: null, decided_at: null, response_note: null, created_at: isoNow() };
    x.c.corrections.push(r);
    submitted(x, 'corrections', r, `missed ${r.punch_type === 'in' ? 'check-in' : 'check-out'} on ${date} at ${r.requested_time}`);
    return ok({ data: correctionRes(x.c, r) }, 201);
  }),
  ...(['approve', 'reject'] as const).map((a) => R('POST', `/corrections/:id/${a}`, (x) => {
    need(x, 'requests.approve');
    decide(x, 'corrections', x.c.corrections.find((r) => r.id === Number(x.p[0])), a === 'approve', (r) => `missed punch on ${(r as Correction).work_date}`, (r) => {
      const cr = r as Correction;
      const owner = find(x.c.users, String(cr.user_id));
      const tt = x.c.timetables.find((t) => t.id === cr.timetable_id);
      const min = sessionMinute(tt, toMin(cr.requested_time));
      const off = tt ? (cr.punch_type === 'in' ? min - toMin(tt.start_time) : min - endMin(tt)) : 0;
      const p = { id: nextId(x.c), user_id: owner.id, work_date: cr.work_date, timetable_id: cr.timetable_id, type: cr.punch_type, at: isoAt(cr.work_date, min), status: tt ? (cr.punch_type === 'in' ? (off > tt.late_grace_minutes ? 'late' : 'normal') : off < 0 ? 'early' : 'normal') : 'normal', offset_minutes: off, mode: 'office' as const, source: 'correction', verified_by: null, latitude: null, longitude: null, accuracy: null, ip: null, location_id: null, distance_meters: null, has_selfie: false, note: cr.reason };
      x.c.punches.push(p);
      cr.punch_id = p.id;
      x.c.audits.unshift({ id: nextId(x.c), employee_id: owner.id, actor_id: x.actor.id, action: 'correction', before: null, after: { work_date: p.work_date, type: p.type, punched_at: p.at, status: p.status }, reason: cr.reason, created_at: isoNow() });
    });
    return ok({ data: correctionRes(x.c, find(x.c.corrections, x.p[0])) });
  })),
  R('POST', '/corrections/:id/cancel', (x) => (cancel(x, x.c.corrections.find((r) => r.id === Number(x.p[0]))), ok({ data: correctionRes(x.c, find(x.c.corrections, x.p[0])) }))),
  R('GET', '/corrections/:id/attachment', () => fail(404, 'not_found', 'Attachments are not stored in the demo.')),

  R('GET', '/overtime', (x) => page(x, scoped(x, x.c.overtime), (r) => overtimeRes(x.c, r))),
  R('POST', '/overtime', (x) => {
    required(x.body, 'work_date', 'start_time', 'end_time', 'reason');
    const minutes = toMin(str(x.body.end_time)) - toMin(str(x.body.start_time));
    if (minutes <= 0) invalid('end_time', 'The end time must be after the start time.');
    const r: Overtime = { id: nextId(x.c), user_id: x.actor.id, work_date: str(x.body.work_date), start_time: str(x.body.start_time), end_time: str(x.body.end_time), minutes, reason: str(x.body.reason), status: 'pending', approver_id: null, decided_by: null, decided_at: null, response_note: null, created_at: isoNow() };
    x.c.overtime.push(r);
    submitted(x, 'overtime', r, `${Math.floor(minutes / 60)}h ${minutes % 60}m on ${r.work_date}`);
    return ok({ data: overtimeRes(x.c, r) }, 201);
  }),
  ...(['approve', 'reject'] as const).map((a) => R('POST', `/overtime/:id/${a}`, (x) => (need(x, 'requests.approve'), decide(x, 'overtime', x.c.overtime.find((r) => r.id === Number(x.p[0])), a === 'approve', (r) => `overtime on ${(r as Overtime).work_date}`), ok({ data: overtimeRes(x.c, find(x.c.overtime, x.p[0])) })))),
  R('POST', '/overtime/:id/cancel', (x) => (cancel(x, x.c.overtime.find((r) => r.id === Number(x.p[0]))), ok({ data: overtimeRes(x.c, find(x.c.overtime, x.p[0])) }))),

  R('GET', '/notifications', (x) => { const mine = x.c.notices.filter((n) => n.user_id === x.actor.id).slice(0, 100); return ok({ data: mine.map(({ user_id: _u, ...n }) => n), unread: mine.filter((n) => !n.read).length }); }),
  R('POST', '/notifications/read-all', (x) => (x.c.notices.filter((n) => n.user_id === x.actor.id).forEach((n) => (n.read = true)), ok({ message: 'ok' }))),
  R('POST', '/notifications/:id/read', (x) => (x.c.notices.filter((n) => n.user_id === x.actor.id && n.id === x.p[0]).forEach((n) => (n.read = true)), ok({ message: 'ok' }))),
  R('POST', '/notifications/broadcast', (x) => {
    need(x, 'settings.manage');
    required(x.body, 'title', 'body');
    const deps = (x.body.department_ids as number[] | null) ?? null;
    const ids = deps?.length ? descendants(x.c, deps) : null;
    const to = x.c.users.filter((u) => u.status === 'active' && (!ids || (u.department_id !== null && ids.includes(u.department_id))));
    notify(x.c, to.map((u) => u.id), 'announcement', str(x.body.title), str(x.body.body), 'notifications');
    return ok({ sent_to: to.length });
  }),
  R('POST', '/devices', () => ok({ registered: true })),
  R('DELETE', '/devices', () => ok({ removed: true })),

  R('GET', '/team', (x) => {
    need(x, 'requests.approve');
    const ids = managedDepartmentIds(x.c, x.actor);
    const members = x.c.users.filter((u) => u.status === 'active' && u.id !== x.actor.id && u.department_id !== null && ids.includes(u.department_id)).sort((a, b) => a.name.localeCompare(b.name));
    const pend = (rows: Req[]) => rows.filter((r) => r.status === 'pending' && members.some((m) => m.id === r.user_id)).length;
    return ok({ data: members.map((m) => { const d = classify(x.c, m, today()); return { id: m.id, name: m.name, employee_code: m.employee_code, position: m.position, department: personRef(x.c, m).department, today: { status: d.status, punches: d.punches, worked_minutes: d.worked_minutes, leave: d.leave, holiday: d.holiday } }; }), pending: { leave: pend(x.c.leaves), corrections: pend(x.c.corrections), overtime: pend(x.c.overtime) } });
  }),

  R('GET', '/dashboard', (x) => {
    need(x, 'staff.create', 'staff.manage', 'checkin.control', 'reports.department');
    const date = x.q.get('date') ?? today();
    const rows = reportPeople(x).map((u) => ({ u, d: classify(x.c, u, date) }));
    const count = (s: string[]) => rows.filter((r) => s.includes(r.d.status)).length;
    const item = (r: (typeof rows)[number]) => ({ user: personRef(x.c, r.u), status: r.d.status, punches: r.d.punches, holiday: r.d.holiday, leave: r.d.leave, worked_minutes: r.d.worked_minutes });
    return ok({ data: { date, totals: { active_employees: rows.length, attended: count(['present', 'late', 'early', 'incomplete', 'in_progress']), late: rows.filter((r) => r.d.late_count > 0).length, on_leave: count(['leave']), absent: count(['absent']), not_yet: count(['not_yet']), holiday: count(['holiday']), day_off: count(['day_off', 'weekend', 'not_started']) }, attendance: rows.filter((r) => ['present', 'late', 'early', 'incomplete', 'in_progress'].includes(r.d.status)).map(item), away: rows.filter((r) => ['absent', 'not_yet', 'holiday', 'day_off', 'weekend', 'leave', 'not_started'].includes(r.d.status)).map(item) } });
  }),
  R('GET', '/reports/sheets', (x) => ok({ data: reportPeople(x).map((u) => sheet(x.c, u, x.q.get('month') ?? today().slice(0, 7))) })),
  R('GET', '/reports/monthly', (x) => ok({ data: monthlyRows(x, x.q.get('month') ?? today().slice(0, 7)) })),
  R('GET', '/reports/daily', (x) => {
    const [from, to] = reportRange(x);
    const list = issues(x);
    const all = dailyRows(x, from, to, []);
    const only = (l: string[]) => all.filter(({ r }) => dayMatches(r, l));
    const rows = list.length ? only(list) : all;
    const per = Math.min(Math.max(num(x.q.get('per_page')) || 100, 1), 500);
    const last = Math.max(1, Math.ceil(rows.length / per));
    const page = Math.min(Math.max(num(x.q.get('page')) || 1, 1), last);
    return ok({
      data: rows.slice((page - 1) * per, page * per).map(({ u, r }) => ({ user: personRef(x.c, u), ...r })),
      meta: { from, to, total: rows.length, current_page: page, last_page: last },
      totals: { late: only(['late']).length, early: only(['early']).length, absent: only(['absent']).length, missing: only(['missing']).length, leave: only(['leave']).length, days: all.length },
    });
  }),
  R('GET', '/reports/grid', (x) => {
    const to = x.q.get('to') ?? today();
    const from = x.q.get('from') ?? addDays(to, -6);
    return ok({ data: reportPeople(x).map((u) => ({ user: personRef(x.c, u), days: range(from, to).map((d) => classify(x.c, u, d)) })) });
  }),
  R('GET', '/reports/export', (x) => {
    const format = x.q.get('format') ?? 'csv';
    if (!['csv', 'xlsx'].includes(format)) fail(422, 'BAD_FORMAT', 'Choose CSV or Excel.');
    const daily = x.q.get('type') === 'daily';
    let table: (string | number | null)[][];
    let period: string;
    if (daily) {
      const month = x.q.get('month');
      const [from, to] = month && !x.q.get('from') ? [`${month}-01`, monthEnd(month)] : reportRange(x);
      period = `${from}_${to}`;
      const list = issues(x);
      const code = leaveCode(x);
      const users = reportPeople(x);
      table = [['Date', 'Employee ID', 'Name', 'Department', 'Status', 'Holiday / leave', 'Punches', 'Late (min)', 'Early (min)', 'Worked (h:mm)', 'Overtime (h:mm)'],
        ...range(from, to).flatMap((d) => users.map((u) => ({ u, r: classify(x.c, u, d) })))
          .filter(({ r }) => (!list.length || dayMatches(r, list)) && (code === null || r.leave?.code === code))
          .map(({ u, r }) => [r.date, u.employee_code, u.name, personRef(x.c, u).department, r.status, r.holiday ?? r.leave?.name ?? '',
            r.punches.map((p) => `${p.type.toUpperCase()} ${p.time}${p.status !== 'normal' ? ` (${p.status})` : ''}`).join(' | '), r.late_minutes, r.early_minutes, hmm(r.worked_minutes), hmm(r.overtime_minutes)])];
    } else {
      const month = x.q.get('month') ?? today().slice(0, 7);
      period = month;
      table = [['Employee ID', 'Name', 'Department', 'Position', 'Scheduled days', 'Working days to date', 'Present', 'Absent', 'Late (times)', 'Late (min)', 'Early leave (times)', 'Early leave (min)', 'Missing punches', 'Leave days', 'Holidays', 'Worked (h:mm)', 'Overtime (h:mm)', 'Attendance %'],
        ...monthlyRows(x, month).map((m) => [m.user.employee_code, m.user.name, m.user.department, m.user.position, m.scheduled_days, m.working_days_to_date, m.present_days, m.absent_days, m.late_count, m.late_minutes, m.early_count, m.early_minutes, m.missing_punches, m.leave_days, m.holidays, hmm(m.worked_minutes), hmm(m.overtime_minutes), m.attendance_rate === null ? null : Math.round(m.attendance_rate * 1000) / 10])];
    }
    const name = `${x.tenant.code}-attendance-${daily ? 'daily' : 'monthly'}-${period}.${format}`;
    const disposition = `attachment; filename="${name}"`;
    return format === 'xlsx'
      ? { status: 200, bytes: xlsx(table, daily ? 'Timesheet' : 'Monthly summary'), headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': disposition } }
      : { status: 200, text: csv(table), headers: { 'Content-Type': 'text/csv; charset=UTF-8', 'Content-Disposition': disposition } };
  }),

  R('GET', '/employees', (x) => {
    need(x, 'staff.create', 'staff.manage', 'checkin.control', 'reports.department');
    let users = visibleUsers(x.c, x.actor, true);
    const s = str(x.q.get('search')).toLowerCase();
    if (s) users = users.filter((u) => [u.name, u.employee_code, u.email ?? ''].some((v) => v.toLowerCase().includes(s)));
    const dep = num(x.q.get('department_id'));
    if (dep) users = users.filter((u) => u.department_id === dep);
    if (x.q.get('role')) users = users.filter((u) => u.role === x.q.get('role'));
    users = users.filter((u) => u.status === (x.q.get('status') || 'active')).sort((a, b) => a.name.localeCompare(b.name));
    return ok({ data: users.slice(0, Number(x.q.get('per_page') ?? 50)).map((u) => userResource(x.c, u)), meta: { total: users.length } });
  }),
  R('GET', '/employees/:id/history', (x) => {
    const u = find(x.c.users, x.p[0]);
    if (u.id !== x.actor.id && !manages(x.c, x.actor, u)) fail(403, 'FORBIDDEN', 'Not allowed.');
    const rows = jobsOf(x.c).filter((j) => j.user_id === u.id).sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.id - a.id);
    return ok({ data: rows.map((j) => ({ id: j.id, effective_from: j.effective_from, effective_to: j.effective_to, department: j.department_name ? { id: j.department_id, name: j.department_name } : null, position: j.position, role: j.role, shift: j.shift_name ? { id: j.shift_id, name: j.shift_name } : null, status: j.status, reason: j.reason, changed_by: j.changed_by, recorded_at: j.recorded_at })) });
  }),
  R('GET', '/employees/:id', (x) => ok({ data: userResource(x.c, find(x.c.users, x.p[0]), true) })),
  R('GET', '/employees/:id/invite', (x) => { const u = find(x.c.users, x.p[0]); if (!manages(x.c, x.actor, u)) fail(403, 'FORBIDDEN', 'Not allowed.'); const key = `${x.tenant.code}:${u.id}`; const token = inviteTokens.get(key) ?? Array.from({ length: 32 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''); inviteTokens.set(key, token); return ok({ payload: `khatt-invite:${x.tenant.code}:${u.employee_code}:${token}`, company: x.tenant.code, employee_code: u.employee_code }); }),
  R('POST', '/employees', (x) => {
    need(x, 'staff.create', 'staff.manage');
    const b = x.body;
    required(b, 'employee_code', 'name');
    if (x.c.users.some((u) => u.employee_code.toLowerCase() === str(b.employee_code).toLowerCase())) invalid('employee_code', 'The employee code has already been taken.');
    const role = (str(b.role) || 'staff') as Role;
    if (!x.can('staff.manage') && (role !== 'staff' || !managedDepartmentIds(x.c, x.actor).includes(num(b.department_id) ?? -1))) fail(403, 'FORBIDDEN', 'You can add staff to your own department only.');
    const active = x.c.users.filter((u) => u.status === 'active');
    if (x.tenant.max_employees && active.length >= x.tenant.max_employees) fail(422, 'EMPLOYEE_LIMIT', `Your plan allows ${x.tenant.max_employees} employees.`);
    if (role === 'admin' && active.filter((u) => u.role === 'admin').length >= x.tenant.max_admins) fail(422, 'ADMIN_LIMIT', `Your plan includes ${x.tenant.max_admins} admin accounts.`);
    const generated = b.password ? null : Math.random().toString(36).slice(2, 12);
    const u: User = { id: nextId(x.c), employee_code: str(b.employee_code), name: str(b.name), email: str(b.email) || null, phone: str(b.phone) || null, password: str(b.password) || generated!, role, department_id: num(b.department_id), position: str(b.position) || null, shift_id: num(b.shift_id), hire_date: str(b.hire_date) || today(), status: 'active', language: (str(b.language) || 'en') as 'en', attendance_rules: (b.attendance_rules as Record<string, unknown>) ?? {}, location_ids: (b.location_ids as number[]) ?? [], must_change_password: !!generated, last_login_at: null };
    x.c.users.push(u);
    jobsOf(x.c).push({ id: jobsOf(x.c).length + 1, user_id: u.id, department_id: u.department_id, department_name: x.c.departments.find((d) => d.id === u.department_id)?.name ?? null, position: u.position, role: u.role, shift_id: u.shift_id, shift_name: x.c.shifts.find((s) => s.id === u.shift_id)?.name ?? null, status: u.status, effective_from: u.hire_date ?? today(), effective_to: null, reason: null, changed_by: { id: x.actor.id, name: x.actor.name }, recorded_at: isoNow() });
    return ok({ data: userResource(x.c, u), password: generated }, 201);
  }),
  R('POST', '/employees/:id/photo', (x) => employeePhoto(x, true)),
  R('DELETE', '/employees/:id/photo', (x) => employeePhoto(x, false)),
  R('PATCH', '/employees/:id', (x) => {
    need(x, 'staff.manage', 'checkin.control');
    const u = find(x.c.users, x.p[0]);
    if (!x.can('staff.manage') && !manages(x.c, x.actor, u)) fail(403, 'FORBIDDEN', 'You cannot edit this person.');
    const allowed = x.can('staff.manage') ? Object.keys(x.body) : ['phone', 'position', 'shift_id', 'attendance_rules', 'location_ids'];
    const from = str(x.body.effective_from) || null;
    if (from && from > today()) fail(422, 'EFFECTIVE_DATE_IN_FUTURE', 'A change can take effect today at the latest.');
    const start = jobStart(x.c, u);
    if (from && start && from < start) fail(422, 'EFFECTIVE_DATE_TOO_EARLY', `A change cannot take effect before ${start}, when the current job period began.`);
    const recordJob = trackJob(x.c, u, from, str(x.body.change_reason) || null, x.actor);
    for (const k of allowed) if (!['password', 'effective_from', 'change_reason'].includes(k) && k in x.body) (u as Record<string, unknown>)[k] = x.body[k];
    recordJob();
    if (x.body.password) Object.assign(u, { password: str(x.body.password), must_change_password: true });
    return ok({ data: userResource(x.c, u, true) });
  }),
  R('POST', '/employees/:id/reset-password', (x) => { const u = find(x.c.users, x.p[0]); if (!x.can('staff.manage') && !manages(x.c, x.actor, u)) fail(403, 'FORBIDDEN', 'Not allowed.'); const pw = Math.random().toString(36).slice(2, 12); Object.assign(u, { password: pw, must_change_password: true }); return ok({ password: pw }); }),

  R('GET', '/departments', (x) => ok({ data: deptRes(x.c) })),
  R('POST', '/departments', (x) => { need(x, 'settings.manage'); required(x.body, 'name'); if (x.body.code && x.c.departments.some((d) => d.code === x.body.code)) invalid('code', 'The code has already been taken.'); const d = { id: nextId(x.c), name: str(x.body.name), code: str(x.body.code) || null, kind: str(x.body.kind) || 'department', parent_id: num(x.body.parent_id), head_user_id: num(x.body.head_user_id), default_shift_id: num(x.body.default_shift_id), location_ids: (x.body.location_ids as number[]) ?? [] }; x.c.departments.push(d); return ok({ data: d }, 201); }),
  R('PATCH', '/departments/:id', (x) => (need(x, 'settings.manage'), ok({ data: Object.assign(find(x.c.departments, x.p[0]), x.body) }))),
  R('DELETE', '/departments/:id', (x) => { need(x, 'settings.manage'); const id = Number(x.p[0]); if (x.c.departments.some((d) => d.parent_id === id)) fail(422, 'HAS_CHILDREN', 'Move or remove its sub-units first.'); x.c.departments = x.c.departments.filter((d) => d.id !== id); x.c.users.filter((u) => u.department_id === id).forEach((u) => (u.department_id = null)); return { status: 204 }; }),

  R('GET', '/timetables', (x) => ok({ data: [...x.c.timetables].map((t) => ({ break_minutes: 0, ...t })).sort((a, b) => a.start_time.localeCompare(b.start_time)) })),
  R('POST', '/timetables', (x) => { need(x, 'settings.manage'); required(x.body, 'name', 'start_time', 'end_time'); const t = { id: nextId(x.c), checkin_opens_before: 60, late_grace_minutes: 10, checkout_closes_after: 240, require_checkout: true, ...x.body, start_time: `${str(x.body.start_time).slice(0, 5)}:00`, end_time: `${str(x.body.end_time).slice(0, 5)}:00` } as Company['timetables'][number]; x.c.timetables.push(t); return ok({ data: t }, 201); }),
  R('PATCH', '/timetables/:id', (x) => { need(x, 'settings.manage'); const t = find(x.c.timetables, x.p[0]); Object.assign(t, x.body); if (x.body.start_time) t.start_time = `${str(x.body.start_time).slice(0, 5)}:00`; if (x.body.end_time) t.end_time = `${str(x.body.end_time).slice(0, 5)}:00`; return ok({ data: t }); }),
  R('DELETE', '/timetables/:id', (x) => (need(x, 'settings.manage'), (x.c.timetables = x.c.timetables.filter((t) => t.id !== Number(x.p[0]))), x.c.shifts.forEach((s) => (s.timetable_ids = s.timetable_ids.filter((i) => i !== Number(x.p[0])))), { status: 204 })),
  R('GET', '/shifts', (x) => ok({ data: shiftRes(x.c) })),
  R('POST', '/shifts', (x) => { need(x, 'settings.manage'); required(x.body, 'name', 'timetable_ids'); if (x.body.is_default) x.c.shifts.forEach((s) => (s.is_default = false)); x.c.shifts.push({ id: nextId(x.c), name: str(x.body.name), color: str(x.body.color) || null, is_default: !!x.body.is_default, timetable_ids: x.body.timetable_ids as number[], weekdays: (x.body.weekdays as Record<string, number[]> | null) ?? null }); return ok({ data: x.c.shifts.at(-1) }, 201); }),
  // The demo applies shift changes at once (the API dates them with effective_from).
  R('PATCH', '/shifts/:id', (x) => { need(x, 'settings.manage'); if (x.body.is_default) x.c.shifts.forEach((s) => (s.is_default = false)); const { effective_from: _f, change_reason: _r, ...b } = x.body; return ok({ data: Object.assign(find(x.c.shifts, x.p[0]), b) }); }),
  R('DELETE', '/shifts/:id', (x) => (need(x, 'settings.manage'), (x.c.shifts = x.c.shifts.filter((s) => s.id !== Number(x.p[0]))), { status: 204 })),

  R('GET', '/holidays', (x) => { const y = x.q.get('year') ?? today().slice(0, 4); return ok({ data: x.c.holidays.filter((h) => h.date.startsWith(y)).map((h) => ({ ...h, active: h.active !== false })).sort((a, b) => a.date.localeCompare(b.date)) }); }),
  R('POST', '/holidays/import', (x) => {
    need(x, 'settings.manage');
    const year = Number(x.body.year);
    const add = holidaysFor(year, nextId(x.c)).filter((h) => !x.c.holidays.some((e) => e.date === h.date));
    add.forEach((h) => (h.id = nextId(x.c)));
    x.c.holidays.push(...add);
    return ok({ imported: add.length, data: x.c.holidays.filter((h) => h.date.startsWith(String(year))) });
  }),
  R('POST', '/holidays', (x) => (need(x, 'settings.manage'), required(x.body, 'date', 'name'), x.c.holidays.push({ id: nextId(x.c), date: str(x.body.date), name: str(x.body.name), local_name: str(x.body.local_name) || null, type: str(x.body.type) || 'company', source: 'manual', active: x.body.active !== false }), ok({ data: x.c.holidays.at(-1) }, 201))),
  R('PATCH', '/holidays/:id', (x) => (need(x, 'settings.manage'), ok({ data: Object.assign(find(x.c.holidays, x.p[0]), x.body) }))),
  R('DELETE', '/holidays/:id', (x) => (need(x, 'settings.manage'), (x.c.holidays = x.c.holidays.filter((h) => h.id !== Number(x.p[0]))), { status: 204 })),

  R('GET', '/locations', (x) => ok({ data: siteRes(x.c) })),
  R('POST', '/locations', (x) => (need(x, 'settings.manage'), required(x.body, 'name'), x.c.sites.push({ id: nextId(x.c), name: str(x.body.name), code: str(x.body.code) || null, address: str(x.body.address) || null, kind: 'circle', latitude: num(x.body.latitude), longitude: num(x.body.longitude), radius_meters: Number(x.body.radius_meters ?? 150), polygon: null, ip_ranges: (x.body.ip_ranges as string[]) ?? [], active: x.body.active !== false, qr: `khatt:${x.c.seq}:${Math.random().toString(16).slice(2, 26)}` }), ok({ data: siteRes(x.c).at(-1) }, 201))),
  R('PATCH', '/locations/:id', (x) => (need(x, 'settings.manage'), ok({ data: Object.assign(find(x.c.sites, x.p[0]), x.body) }))),
  R('DELETE', '/locations/:id', (x) => (need(x, 'settings.manage'), (x.c.sites = x.c.sites.filter((s) => s.id !== Number(x.p[0]))), { status: 204 })),
  R('GET', '/audit-log', (x) => (need(x, 'settings.manage'), ok(listChanges(x.c.changes ?? [], x.q)))),
  R('POST', '/locations/map-link', (x) => {
    need(x, 'settings.manage');
    const url = str(x.body.url).trim();
    let u: URL | null = null;
    try { u = new URL(url); } catch { u = null; }
    const host = u?.hostname.toLowerCase() ?? '';
    const short = u?.protocol === 'https:' && (host === 'maps.app.goo.gl' || (host === 'goo.gl' && u.pathname.startsWith('/maps')));
    const google = short || (u?.protocol === 'https:' && (/^maps\.google\.[a-z.]{2,8}$/.test(host) || (/^(www\.)?google\.[a-z.]{2,8}$/.test(host) && u.pathname.startsWith('/maps'))));
    if (!google) fail(422, 'NOT_A_MAP_LINK', 'Paste a Google Maps link, e.g. from Share → Copy link.');
    if (short) fail(422, 'SHORT_LINK_IN_DEMO', 'This browser demo cannot open short links. Open the link, then copy the full address from the browser bar and paste it here.');
    const text = decodeURIComponent(url);
    for (const re of [/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/, /@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/, /[?&](?:q|query|ll|destination)=(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/]) {
      const m = re.exec(text);
      if (m) {
        const place = /\/maps\/place\/([^/@?]+)/.exec(url);
        return ok({ data: { latitude: Number(Number(m[1]).toFixed(7)), longitude: Number(Number(m[2]).toFixed(7)), name: place ? decodeURIComponent(place[1].replace(/\+/g, ' ')) : null } });
      }
    }
    return fail(422, 'NO_COORDINATES', 'That link has no map position. Open the place in Google Maps, tap Share and copy the link again.');
  }),
  R('GET', '/locations/:id/qr', (x) => { const s = find(x.c.sites, x.p[0]); if (x.q.get('rotate')) s.qr = `khatt:${s.id}:${Math.random().toString(16).slice(2, 26)}`; return ok({ payload: s.qr, location: { id: s.id, name: s.name } }); }),

  R('GET', '/roster', (x) => {
    need(x, 'checkin.control', 'corrections.edit');
    const from = x.q.get('from') ?? `${today().slice(0, 7)}-01`;
    const to = x.q.get('to') ?? monthEnd(today().slice(0, 7));
    const scope = isAdmin(x.actor) ? null : managedDepartmentIds(x.c, x.actor);
    const rows = x.c.roster.filter((o) => o.start_date <= to && o.end_date >= from && (!scope || (o.department_id !== null && scope.includes(o.department_id)) || scope.includes(x.c.users.find((u) => u.id === o.user_id)?.department_id ?? -1)));
    return ok({ data: rows.sort((a, b) => a.start_date.localeCompare(b.start_date)).map((o) => ({ ...o, user: o.user_id ? (({ id, name, employee_code }) => ({ id, name, employee_code }))(find(x.c.users, String(o.user_id))) : null, department: o.department_id ? { id: o.department_id, name: x.c.departments.find((d) => d.id === o.department_id)?.name } : null, shift: o.shift_id ? { id: o.shift_id, name: x.c.shifts.find((s) => s.id === o.shift_id)?.name } : null })) });
  }),
  R('POST', '/roster', (x) => { need(x, 'checkin.control', 'corrections.edit'); required(x.body, 'start_date', 'end_date', 'kind'); if (!x.body.user_id && !x.body.department_id) invalid('user_id', 'Choose a person or a department.'); const o = { id: nextId(x.c), user_id: num(x.body.user_id), department_id: num(x.body.department_id), start_date: str(x.body.start_date), end_date: str(x.body.end_date), kind: str(x.body.kind) as 'day_off', shift_id: num(x.body.shift_id), note: str(x.body.note) || null, created_by: x.actor.id }; x.c.roster.push(o); return ok({ data: o }, 201); }),
  R('DELETE', '/roster/:id', (x) => (need(x, 'checkin.control', 'corrections.edit'), (x.c.roster = x.c.roster.filter((o) => o.id !== Number(x.p[0]))), { status: 204 })),

  R('GET', '/punches/audits', (x) => ok({ data: x.c.audits.filter((a) => visibleUsers(x.c, x.actor, true).some((u) => u.id === a.employee_id)).map((a) => ({ ...a, actor: a.actor_id ? { id: a.actor_id, name: x.c.users.find((u) => u.id === a.actor_id)?.name } : null })) })),
  R('GET', '/punches', (x) => {
    need(x, 'checkin.control', 'corrections.edit');
    const from = x.q.get('from') ?? today();
    const to = x.q.get('to') ?? from;
    const vis = new Set(visibleUsers(x.c, x.actor, true).map((u) => u.id));
    return ok({ data: x.c.punches.filter((p) => p.work_date >= from && p.work_date <= to && vis.has(p.user_id)).sort((a, b) => a.at.localeCompare(b.at)).map((p) => adminPunch(x.c, p)) });
  }),
  R('POST', '/punches', (x) => {
    need(x, 'checkin.control', 'corrections.edit');
    required(x.body, 'user_id', 'work_date', 'type', 'time', 'reason');
    const u = find(x.c.users, str(x.body.user_id));
    const tt = x.c.timetables.find((t) => t.id === num(x.body.timetable_id)) ?? null;
    const min = sessionMinute(tt, toMin(str(x.body.time)));
    const off = tt ? (x.body.type === 'in' ? min - toMin(tt.start_time) : min - endMin(tt)) : 0;
    const p = { id: nextId(x.c), user_id: u.id, work_date: str(x.body.work_date), timetable_id: tt?.id ?? null, type: str(x.body.type) as 'in', at: isoAt(str(x.body.work_date), min), status: tt ? (x.body.type === 'in' ? (off > tt.late_grace_minutes ? 'late' : 'normal') : off < 0 ? 'early' : 'normal') : 'normal', offset_minutes: off, mode: 'office' as const, source: 'manual', verified_by: null, latitude: null, longitude: null, accuracy: null, ip: null, location_id: null, distance_meters: null, has_selfie: false, note: str(x.body.reason) };
    x.c.punches.push(p);
    x.c.audits.unshift({ id: nextId(x.c), employee_id: u.id, actor_id: x.actor.id, action: 'create', before: null, after: { work_date: p.work_date, type: p.type, punched_at: p.at, status: p.status }, reason: str(x.body.reason), created_at: isoNow() });
    return ok({ data: adminPunch(x.c, p) }, 201);
  }),
  R('PATCH', '/punches/:id', (x) => {
    need(x, 'checkin.control', 'corrections.edit');
    required(x.body, 'time', 'reason');
    const p = find(x.c.punches, x.p[0]);
    const before = { work_date: p.work_date, type: p.type, punched_at: p.at, status: p.status };
    const tt = x.c.timetables.find((t) => t.id === p.timetable_id);
    const min = sessionMinute(tt, toMin(str(x.body.time)));
    const off = tt ? (p.type === 'in' ? min - toMin(tt.start_time) : min - endMin(tt)) : 0;
    Object.assign(p, { at: isoAt(p.work_date, min), offset_minutes: off, status: tt ? (p.type === 'in' ? (off > tt.late_grace_minutes ? 'late' : 'normal') : off < 0 ? 'early' : 'normal') : p.status });
    x.c.audits.unshift({ id: nextId(x.c), employee_id: p.user_id, actor_id: x.actor.id, action: 'update', before, after: { work_date: p.work_date, type: p.type, punched_at: p.at, status: p.status }, reason: str(x.body.reason), created_at: isoNow() });
    return ok({ data: adminPunch(x.c, p) });
  }),
  R('DELETE', '/punches/:id', (x) => {
    need(x, 'checkin.control', 'corrections.edit');
    const p = find(x.c.punches, x.p[0]);
    x.c.punches = x.c.punches.filter((r) => r.id !== p.id);
    x.c.audits.unshift({ id: nextId(x.c), employee_id: p.user_id, actor_id: x.actor.id, action: 'delete', before: { work_date: p.work_date, type: p.type, punched_at: p.at, status: p.status }, after: null, reason: str(x.body.reason), created_at: isoNow() });
    return { status: 204 };
  }),
  R('GET', '/punches/:id/selfie', () => fail(404, 'not_found', 'Selfies are not stored in the demo.')),

  R('GET', '/settings', (x) => (need(x, 'settings.manage'), ok({ data: { ...x.c.settings, telegram_bot_token: x.c.settings.telegram_bot_token ? '••••••' : null }, company: { name: x.tenant.name, code: x.tenant.code, timezone: x.tenant.timezone } }))),
  R('PUT', '/settings', (x) => { need(x, 'settings.manage'); const b = { ...x.body }; if (b.telegram_bot_token === '••••••') delete b.telegram_bot_token; Object.assign(x.c.settings, b); return ok({ data: x.c.settings, company: { name: x.tenant.name, code: x.tenant.code, timezone: x.tenant.timezone } }); }),
];

function adminPunch(c: Company, p: Company['punches'][number]) {
  const u = c.users.find((x) => x.id === p.user_id);
  const s = c.sites.find((x) => x.id === p.location_id);
  return { id: p.id, user: u ? { id: u.id, name: u.name, employee_code: u.employee_code } : null, work_date: p.work_date, session: c.timetables.find((t) => t.id === p.timetable_id)?.name ?? null, timetable_id: p.timetable_id, type: p.type, time: timeOf(p.at), at: p.at, status: p.status, offset_minutes: p.offset_minutes, mode: p.mode, source: p.source, verified_by: p.verified_by, site: s ? { id: s.id, name: s.name, code: s.code } : null, distance_meters: p.distance_meters, latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy, ip: p.ip, has_selfie: p.has_selfie, note: p.note };
}

/* ---------------------------------------------------------------- central */
type CRoute = [string, RegExp, (x: CentralCtx) => Result];
const C = (method: string, path: string, h: (x: CentralCtx) => Result): CRoute => [method, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), h];
const tenantById = (s: State, id: string) => s.tenants.find((t) => t.id === id) ?? fail(404, 'not_found', 'Company not found.');
const centralRoutes: CRoute[] = [
  C('GET', '/central/tenants', (x) => {
    let rows = [...x.state.tenants];
    const s = str(x.q.get('search')).toLowerCase();
    if (s) rows = rows.filter((t) => t.name.toLowerCase().includes(s) || t.code.includes(s));
    if (x.q.get('status')) rows = rows.filter((t) => t.status === x.q.get('status'));
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return ok({ data: rows.map(tenantResource), meta: { total: rows.length, current_page: 1, last_page: 1 } });
  }),
  C('POST', '/central/tenants', (x) => {
    const b = x.body;
    required(b, 'name', 'code');
    const code = str(b.code).toLowerCase();
    if (!/^[a-z][a-z0-9-]{2,29}$/.test(code)) invalid('code', 'Use 3–30 lowercase letters, numbers or dashes, starting with a letter.');
    if (x.state.tenants.some((t) => t.code === code)) invalid('code', 'The code has already been taken.');
    const maxAdmins = Number(b.max_admins ?? 3);
    const input = ((b.admins as { name?: string; employee_code?: string; email?: string; password?: string }[] | undefined) ?? []).slice(0, maxAdmins);
    while (input.length < Math.min(3, maxAdmins)) input.push({});
    const admins = input.map((a, i) => ({ name: a.name || `${str(b.name)} Admin ${i + 1}`, employee_code: a.employee_code || `ADMIN${i + 1}`, email: a.email || null, password: a.password || Math.random().toString(36).slice(2, 14) }));
    const t: Tenant = { id: `t-${code}`, name: str(b.name), code, status: 'active', timezone: str(b.timezone) || 'Asia/Phnom_Penh', country_code: str(b.country_code) || 'KH', contact_name: str(b.contact_name) || null, contact_email: str(b.contact_email) || null, plan: str(b.plan) || null, max_employees: num(b.max_employees), max_admins: maxAdmins, expires_at: str(b.expires_at) || null, created_at: isoNow() };
    x.state.tenants.push(t);
    x.state.companies[code] = blankCompany(admins);
    return ok({ data: tenantResource(t), admins: x.state.companies[code].users.map((u, i) => ({ id: u.id, employee_code: u.employee_code, name: u.name, email: u.email, password: input[i]?.password ? null : u.password })) }, 201);
  }),
  C('GET', '/central/audit-log', (x) => ok(listChanges(x.state.platformLog ?? [], x.q))),
  C('GET', '/central/monitoring', (x) => ok(monitoring(x.state))),
  C('GET', '/central/tenants/:id', (x) => {
    const t = tenantById(x.state, x.p[0]);
    const c = x.state.companies[t.code];
    return ok({ data: tenantResource(t), stats: { employees: c.users.length, active_employees: c.users.filter((u) => u.status === 'active').length, admins: c.users.filter((u) => u.role === 'admin').map((u) => ({ id: u.id, employee_code: u.employee_code, name: u.name, email: u.email })) } });
  }),
  C('PATCH', '/central/tenants/:id', (x) => { const t = tenantById(x.state, x.p[0]); const { code: _code, ...rest } = x.body; Object.assign(t, rest); return ok({ data: tenantResource(t) }); }),
  C('POST', '/central/tenants/:id/suspend', (x) => ok({ data: tenantResource(Object.assign(tenantById(x.state, x.p[0]), { status: 'suspended' })) })),
  C('POST', '/central/tenants/:id/activate', (x) => ok({ data: tenantResource(Object.assign(tenantById(x.state, x.p[0]), { status: 'active' })) })),
  C('POST', '/central/tenants/:id/reset-admin-password', (x) => {
    const t = tenantById(x.state, x.p[0]);
    const c = x.state.companies[t.code];
    const admin = c.users.find((u) => u.id === num(x.body.user_id) && u.role === 'admin') ?? c.users.find((u) => u.role === 'admin') ?? fail(404, 'not_found', 'No admin found.');
    const pw = Math.random().toString(36).slice(2, 12);
    Object.assign(admin!, { password: pw, must_change_password: true, status: 'active' });
    return ok({ admin: { id: admin!.id, employee_code: admin!.employee_code, name: admin!.name }, password: pw });
  }),
  // Demo version of the platform owner's data reset (the real one also rebuilds the default set-up).
  C('POST', '/central/tenants/:id/reset-data', (x) => {
    const t = tenantById(x.state, x.p[0]);
    if (str(x.body.confirm) !== t.code) fail(422, 'CONFIRMATION_MISMATCH', 'Type the company code exactly to confirm.');
    const c = x.state.companies[t.code];
    const deleted = { attendance_punches: c.punches.length, leave_requests: c.leaves.length, attendance_corrections: c.corrections.length, overtime_requests: c.overtime.length };
    Object.assign(c, { punches: [], leaves: [], corrections: [], overtime: [], audits: [] });
    if (x.body.scope === 'everything') Object.assign(c, { users: c.users.filter((u) => u.role === 'admin'), roster: [], notices: [], sites: [] });
    return ok({ scope: x.body.scope, deleted });
  }),
];

/* ------------------------------------------------------------------ auth */
const token = (typ: 'central' | 'tenant', uid: number, code = '') => `demo.${typ}.${uid}.${code}.${Math.random().toString(36).slice(2, 10)}`;
function tokens(typ: 'central' | 'tenant', uid: number, code = '') {
  return { access_token: token(typ, uid, code), token_type: 'Bearer', expires_in: 86400, refresh_token: `r${token(typ, uid, code)}` };
}
function parseToken(raw: string) {
  const [, typ, uid, code] = raw.replace(/^r/, '').split('.');
  return { typ: typ as 'central' | 'tenant', uid: Number(uid), code };
}

function employeePhoto(x: Ctx, set: boolean): Result {
  const u = find(x.c.users, x.p[0]);
  if (!(x.can('staff.manage') || (x.can('staff.create') && manages(x.c, x.actor, u)))) fail(403, 'FORBIDDEN', 'This action is unauthorized.');
  if (set && (typeof x.body.photo !== 'string' || !x.body.photo.startsWith('data:image/'))) invalid('photo', 'The photo field must be an image.');
  u.photo = set ? str(x.body.photo) : null;
  return ok({ data: userResource(x.c, u, true) });
}

/* ------------------------------------------------------------ monitoring */
// The demo has no databases or push service: sizes are estimated from the saved
// data, and push counts are the in-app notifications of the last 7 days.
function monitoring(state: State) {
  const day = today();
  const week = addDays(day, -6);
  const companies = state.tenants.map((t) => {
    const c = state.companies[t.code];
    const people = c?.users.filter((u) => u.status === 'active') ?? [];
    const times = [...(c?.punches.map((p) => p.at) ?? []), ...people.map((u) => u.last_login_at ?? '')].filter(Boolean).sort();
    const expired = !!t.expires_at && t.expires_at < day;
    return {
      id: t.id, code: t.code, name: t.name, status: t.status, expired, expires_at: t.expires_at, plan: t.plan, max_employees: t.max_employees,
      database_mb: Math.round((8.2 + (c ? JSON.stringify(c).length / 1048576 * 6 : 0)) * 10) / 10,
      employees: people.length, admins: people.filter((u) => u.role === 'admin').length, devices: people.filter((u) => u.last_login_at).length,
      checkins_today: c?.punches.filter((p) => p.work_date === day && p.type === 'in').length ?? 0,
      last_activity: times.at(-1) ?? null, error: null,
      push: { sent: c?.notices.filter((n) => n.created_at.slice(0, 10) >= week).length ?? 0, failed: 0, gone: 0 },
    };
  });
  const failed = (state.platformLog ?? []).filter((e) => e.action === 'company.create_failed').slice(0, 10)
    .map((e) => ({ at: e.at, by: e.actor?.name ?? null, code: String(e.after?.code ?? ''), name: String(e.after?.name ?? ''), error: String(e.after?.error ?? '') }));
  const sum = (f: (c: (typeof companies)[number]) => number) => companies.reduce((a, c) => a + f(c), 0);
  return {
    generated_at: isoNow(),
    totals: {
      companies: companies.length, active: companies.filter((c) => c.status === 'active').length, suspended: companies.filter((c) => c.status === 'suspended').length,
      expired: companies.filter((c) => c.expired).length, employees: sum((c) => c.employees), checkins_today: sum((c) => c.checkins_today),
      database_mb: Math.round(sum((c) => c.database_mb) * 10) / 10, central_mb: 9.4, push_sent_7d: sum((c) => c.push.sent), push_failed_7d: 0, failed_setups: failed.length,
    },
    companies,
    failed_setups: failed,
  };
}

/* ------------------------------------------------------- forgot password */
// Codes live only in this page's memory; the demo shows the code instead of emailing it.
const resetCodes = new Map<string, { code: string; expires: number; attempts: number }>();
function companyUser(state: State, body: Body) {
  const t = state.tenants.find((x) => x.code === str(body.company).trim().toLowerCase() && x.status === 'active');
  const c = t ? state.companies[t.code] : undefined;
  const login = str(body.username).trim().toLowerCase();
  const u = c?.users.find((x) => x.status === 'active' && (x.employee_code.toLowerCase() === login || x.email?.toLowerCase() === login));
  return t && c && u ? { t, c, u } : null;
}
function forgotPassword(state: State, body: Body): Result {
  required(body, 'company', 'username');
  const message = 'If those details match an account, we have emailed it a code. No email on the account? We have asked HR to reset your password.';
  const found = companyUser(state, body);
  if (!found) return ok({ message, code_length: 6 });
  const { t, c, u } = found;
  if (u.email) {
    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    resetCodes.set(`${t.code}:${u.id}`, { code, expires: Date.now() + 15 * 60_000, attempts: 0 });
    return ok({ message, code_length: 6, demo_code: code });
  }
  const helpers = c.users.filter((x) => x.id !== u.id && x.status === 'active' && (x.role === 'admin' || (x.role === 'supervisor' && manages(c, x, u))));
  notify(c, helpers.map((x) => x.id), 'password.help', 'Password reset requested', `${u.name} (${u.employee_code}) cannot sign in and asks for a new password. Reset it on their employee page.`, 'employees');
  return ok({ message, code_length: 6 });
}
function resetPassword(state: State, body: Body): Result {
  required(body, 'company', 'username', 'code', 'password');
  if (str(body.password).length < 8) invalid('password', 'The password field must be at least 8 characters.');
  if (str(body.password) !== str(body.password_confirmation)) invalid('password', 'The password field confirmation does not match.');
  const found = companyUser(state, body);
  const entry = found ? resetCodes.get(`${found.t.code}:${found.u.id}`) : undefined;
  if (!found || !entry || entry.expires < Date.now() || entry.attempts >= 5 || entry.code !== str(body.code).trim()) {
    if (entry) entry.attempts++;
    fail(422, 'INVALID_CODE', 'That code is wrong or has expired. Ask for a new one.');
  }
  resetCodes.delete(`${found!.t.code}:${found!.u.id}`);
  Object.assign(found!.u, { password: str(body.password), must_change_password: false });
  return ok({ message: 'Password changed. Sign in with your new password.' });
}

/** One-time codes in the demo's sign-in QR codes, by `company:userId`. */
const inviteTokens = new Map<string, string>();

function auth(state: State, body: Body): Result {
  if (body.grant_type === 'refresh_token') {
    const t = parseToken(str(body.refresh_token));
    return ok(tokens(t.typ, t.uid, t.code));
  }
  if (body.grant_type === 'invite') {
    const t = state.tenants.find((x) => x.code === str(body.company).trim().toLowerCase());
    const c = t ? state.companies[t.code] : undefined;
    const u = c?.users.find((x) => x.employee_code.toLowerCase() === str(body.username).trim().toLowerCase());
    if (!t || !u || !str(body.invite_token) || inviteTokens.get(`${t.code}:${u.id}`) !== str(body.invite_token)) {
      return { status: 401, json: { error: 'invalid_grant', message: 'This sign-in QR code is not valid any more. Ask HR to show it again.' } };
    }
    if (u.status !== 'active') return { status: 403, json: { error: 'account_disabled', message: 'Your account is disabled. Contact HR.' } };
    inviteTokens.delete(`${t.code}:${u.id}`);
    u.last_login_at = isoNow();
    return ok({ ...tokens('tenant', u.id, t.code), user: userResource(c!, u), tenant: tenantResource(t) });
  }
  const company = str(body.company).trim().toLowerCase();
  const username = str(body.username).trim().toLowerCase();
  const password = str(body.password);
  if (!company) {
    if (username !== state.owner.email || password !== state.owner.password) return { status: 401, json: { error: 'invalid_grant', message: 'Email or password is incorrect.' } };
    return ok({ ...tokens('central', state.owner.id), user: { id: 1, name: state.owner.name, email: state.owner.email, role: 'super_admin' } });
  }
  const t = state.tenants.find((x) => x.code === company);
  const c = t ? state.companies[t.code] : undefined;
  const u = c?.users.find((x) => x.employee_code.toLowerCase() === username || x.email?.toLowerCase() === username);
  if (!t || !u || u.password !== password) return { status: 401, json: { error: 'invalid_grant', message: 'Company, employee ID or password is incorrect.' } };
  if (t.expires_at && t.expires_at < today()) return { status: 403, json: { error: 'subscription_expired', message: "This company's subscription has expired. Contact your provider." } };
  if (t.status !== 'active') return { status: 403, json: { error: 'account_suspended', message: 'This company account is suspended. Contact your provider.' } };
  if (u.status !== 'active') return { status: 403, json: { error: 'account_disabled', message: 'Your account is disabled. Contact HR.' } };
  u.last_login_at = isoNow();
  return ok({ ...tokens('tenant', u.id, t.code), user: userResource(c!, u), tenant: tenantResource(t) });
}

/** Routes one API call against the in-memory state. */
export function handle(state: State, method: string, path: string, q: URLSearchParams, body: Body, authorization: string | null): Result {
  try {
    if (path === '/auth/token' && method === 'POST') return auth(state, body);
    if (path === '/auth/password/forgot' && method === 'POST') return forgotPassword(state, body);
    if (path === '/auth/password/reset' && method === 'POST') return resetPassword(state, body);
    if (path === '/auth/logout') return ok({ message: 'Signed out.' });
    const raw = authorization?.replace(/^Bearer /, '');
    if (!raw) return { status: 401, json: { message: 'Unauthenticated.' } };
    const t = parseToken(raw);
    if (t.typ === 'central') {
      if (path === '/me') return ok({ type: 'super_admin', user: { id: state.owner.id, name: state.owner.name, email: state.owner.email, role: 'super_admin', platform_role: 'owner', all_tenants: true, permissions: ['tenants.view', 'tenants.create', 'tenants.update', 'tenants.admin_passwords', 'tenants.reset_data', 'audit.view', 'monitoring.view', 'users.manage'] } });
      // The demo has only its owner; adding portal users needs the real server.
      if (path === '/central/users' && method === 'GET') return ok({ data: [{ id: state.owner.id, name: state.owner.name, email: state.owner.email, role: 'owner', status: 'active', permissions: [], all_tenants: true, tenants: [], last_login_at: null, created_at: null }], permissions: [] });
      if (path === '/me/password') return (state.owner.password = str(body.password)), ok({ message: 'Password changed.' });
      for (const [m, re, h] of centralRoutes) {
        const match = method === m && re.exec(path);
        if (!match) continue;
        const done = trackPlatform(method, path, state);
        const res = h({ state, q, body, p: match.slice(1) });
        done?.(res);
        return res;
      }
      return fail(403, 'FORBIDDEN', 'Platform owners manage companies only.');
    }
    const tenant = state.tenants.find((x) => x.code === t.code);
    const c = tenant ? state.companies[tenant.code] : undefined;
    const actor = c?.users.find((u) => u.id === t.uid);
    if (!tenant || !c || !actor || actor.status !== 'active' || tenant.status !== 'active') return { status: 401, json: { message: 'Unauthenticated.' } };
    if (path === '/me' && method === 'PATCH') {
      if ('language' in body) {
        if (!['en', 'km'].includes(str(body.language))) return { status: 422, json: { message: 'The selected language is invalid.' } };
        actor.language = str(body.language) as 'en' | 'km';
      }
      if ('phone' in body) {
        const phone = body.phone === null ? '' : str(body.phone).trim();
        if (phone && !/^\+?[0-9][0-9 ()-]{5,28}$/.test(phone)) return { status: 422, json: { message: 'The phone field format is invalid.', errors: { phone: ['The phone field format is invalid.'] } } };
        actor.phone = phone || null;
      }
    }
    if (path === '/me/photo') {
      if (method === 'POST') {
        if (typeof body.photo !== 'string' || !body.photo.startsWith('data:image/')) return { status: 422, json: { message: 'The photo field must be an image.', errors: { photo: ['The photo field must be an image.'] } } };
        actor.photo = body.photo;
      } else if (method === 'DELETE') actor.photo = null;
      return ok({ type: 'tenant', user: userResource(c, actor), tenant: tenantResource(tenant) });
    }
    if (path === '/me') return ok({ type: 'tenant', user: userResource(c, actor), tenant: tenantResource(tenant) });
    if (path === '/me/password') {
      if (str(body.current_password) !== actor.password) return { status: 422, json: { message: 'Your current password is incorrect.', errors: { current_password: ['Your current password is incorrect.'] } } };
      Object.assign(actor, { password: str(body.password), must_change_password: false });
      return ok({ message: 'Password changed.' });
    }
    const perms = PERMISSIONS[actor.role];
    const can = (...p: string[]) => p.some((x) => perms.includes(x));
    for (const [m, re, h] of tenantRoutes) {
      const match = method === m && re.exec(path);
      if (!match) continue;
      const done = trackCompany(method, path, body, c, actor);
      const res = h({ state, q, body, p: match.slice(1), actor, c, tenant, can });
      done?.(res);
      return res;
    }
    return { status: 404, json: { message: `No demo route for ${method} ${path}` } };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, json: { error: e.code, message: e.message, ...(e.errors ? { errors: e.errors } : {}) } };
    console.error('[demo api]', e);
    return { status: 500, json: { message: 'Demo server error.' } };
  }
}

export { minOf };
