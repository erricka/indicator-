import { addDays, dow, isoNow, minOf, monthEnd, nowMinutes, range, timeOf, today, toMin } from './clock';
import type { Company, Leave, Punch, Shift, Timetable, User } from './model';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public errors?: Record<string, string[]>) {
    super(message);
  }
}
export const fail = (status: number, code: string, message: string): never => {
  throw new HttpError(status, code, message);
};
export const invalid = (field: string, message: string): never => {
  throw new HttpError(422, 'validation', message, { [field]: [message] });
};

export const nextId = (c: Company) => ++c.seq;

/* ------------------------------------------------------------- structure */
export function descendants(c: Company, ids: number[]): number[] {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of c.departments) if (d.parent_id && out.has(d.parent_id) && !out.has(d.id)) (out.add(d.id), (grew = true));
  }
  return [...out];
}
export const managedDepartmentIds = (c: Company, u: User) => descendants(c, c.departments.filter((d) => d.head_user_id === u.id).map((d) => d.id));
export const isAdmin = (u: User) => u.role === 'admin';
export function manages(c: Company, actor: User, target: User) {
  if (isAdmin(actor)) return true;
  return target.department_id !== null && managedDepartmentIds(c, actor).includes(target.department_id) && target.id !== actor.id;
}
export function visibleUsers(c: Company, actor: User, permsDept: boolean) {
  if (isAdmin(actor)) return c.users;
  if (permsDept) {
    const ids = managedDepartmentIds(c, actor);
    return c.users.filter((u) => u.id === actor.id || (u.department_id !== null && ids.includes(u.department_id)));
  }
  return c.users.filter((u) => u.id === actor.id);
}
/** Head of the requester's unit, walking up the tree; null means company admins decide. */
export function approverFor(c: Company, u: User): User | null {
  let dept = c.departments.find((d) => d.id === u.department_id);
  while (dept) {
    const head = c.users.find((x) => x.id === dept!.head_user_id);
    if (head && head.id !== u.id && head.status === 'active') return head;
    dept = c.departments.find((d) => d.id === dept!.parent_id);
  }
  return null;
}

/* -------------------------------------------------------------- calendar */
export type DayInfo = { date: string; working: boolean; reason: string | null; holiday: string | null; shift: Shift | null; timetables: Timetable[] };

export function shiftFor(c: Company, u: User, shiftId?: number | null): Shift | null {
  const dept = c.departments.find((d) => d.id === u.department_id);
  const id = shiftId ?? u.shift_id ?? dept?.default_shift_id ?? c.shifts.find((s) => s.is_default)?.id;
  return c.shifts.find((s) => s.id === id) ?? c.shifts[0] ?? null;
}
export const timetablesOf = (c: Company, s: Shift | null) =>
  (s?.timetable_ids ?? []).map((id) => c.timetables.find((t) => t.id === id)!).filter(Boolean).sort((a, b) => a.start_time.localeCompare(b.start_time));

export function dayInfo(c: Company, u: User, date: string): DayInfo {
  // Before someone's first day nothing is expected of them.
  if (u.hire_date && date < u.hire_date) return { date, working: false, reason: 'not_started', holiday: null, shift: null, timetables: [] };
  const depts = u.department_id ? ancestors(c, u.department_id) : [];
  const ov = c.roster.find((o) => o.start_date <= date && o.end_date >= date && (o.user_id === u.id || (o.department_id !== null && depts.includes(o.department_id))));
  const holiday = c.holidays.find((h) => h.date === date && h.active !== false);
  if (ov?.kind === 'day_off') return { date, working: false, reason: 'day_off', holiday: null, shift: null, timetables: [] };
  const forced = ov?.kind === 'work_day';
  if (holiday && !forced) return { date, working: false, reason: 'holiday', holiday: holiday.name, shift: null, timetables: [] };
  const shift = shiftFor(c, u, ov?.kind === 'shift' ? ov.shift_id : null);
  let timetables = timetablesOf(c, shift);
  if (shift?.weekdays) {
    // A shift with a weekday pattern decides its own rest days (the company weekend does not apply).
    const ids = shift.weekdays[String(dow(date))] ?? [];
    if (!ids.length && !forced) return { date, working: false, reason: 'weekend', holiday: null, shift: null, timetables: [] };
    if (ids.length) timetables = timetables.filter((t) => ids.includes(t.id));
  } else if (c.settings.weekend_days.includes(dow(date)) && !forced) return { date, working: false, reason: 'weekend', holiday: null, shift: null, timetables: [] };
  return { date, working: !!shift && timetables.length > 0, reason: shift ? null : 'no_shift', holiday: null, shift, timetables };
}
function ancestors(c: Company, id: number) {
  const out: number[] = [];
  let d = c.departments.find((x) => x.id === id);
  while (d) (out.push(d.id), (d = c.departments.find((x) => x.id === d!.parent_id)));
  return out;
}

/* ----------------------------------------------------------------- leave */
export function countDays(c: Company, u: User, start: string, end: string, part: string, from?: string | null, to?: string | null) {
  const dates = range(start, end).filter((d) => dayInfo(c, u, d).working);
  if (part === 'full') return dates.length;
  if (!dates.length) return 0;
  if (part === 'am' || part === 'pm') return 0.5;
  const tts = dayInfo(c, u, dates[0]).timetables;
  const total = tts.reduce((a, t) => a + toMin(t.end_time) - toMin(t.start_time), 0) || 480;
  return Math.round(((toMin(to ?? '00:00') - toMin(from ?? '00:00')) / total) * 100) / 100;
}
export function period(c: Company, u: User, date = today()) {
  if (c.settings.leave_reset_basis === 'hire_anniversary' && u.hire_date) {
    const md = u.hire_date.slice(5);
    let start = `${date.slice(0, 4)}-${md}`;
    if (start > date) start = `${Number(date.slice(0, 4)) - 1}-${md}`;
    return { start, end: addDays(`${Number(start.slice(0, 4)) + 1}-${md}`, -1) };
  }
  return { start: `${date.slice(0, 4)}-01-01`, end: `${date.slice(0, 4)}-12-31` };
}
export function balances(c: Company, u: User) {
  const p = period(c, u);
  return c.leaveTypes.filter((t) => t.active).sort((a, b) => a.position - b.position).map((t) => {
    const key = `${u.id}:${t.id}:${p.start}`;
    const mine = c.leaves.filter((l) => l.user_id === u.id && l.leave_type_id === t.id && l.start_date >= p.start && l.start_date <= p.end);
    const used = mine.filter((l) => l.status === 'approved').reduce((a, l) => a + l.days, 0);
    const pending = mine.filter((l) => l.status === 'pending').reduce((a, l) => a + l.days, 0);
    const entitled = c.entitlements[key] ?? t.days_per_year;
    return {
      balance_id: u.id * 1000 + t.id, leave_type_id: t.id, name: t.name, code: t.code, color: t.color, is_paid: t.is_paid, requires_attachment: t.requires_attachment,
      period_start: p.start, period_end: p.end, entitled, used, pending: Math.round(pending * 100) / 100, remaining: Math.round((entitled - used) * 100) / 100,
    };
  });
}
export const leaveOn = (c: Company, u: User, date: string): Leave | undefined =>
  c.leaves.find((l) => l.user_id === u.id && l.status === 'approved' && l.start_date <= date && l.end_date >= date);

/* ------------------------------------------------------------ attendance */
export const punchesOn = (c: Company, u: User, date: string) => c.punches.filter((p) => p.user_id === u.id && p.work_date === date).sort((a, b) => a.at.localeCompare(b.at));

/** An overnight session (22:00–06:00) ends the next day; it belongs to the day it starts. */
export const overnight = (t: Timetable) => t.end_time.slice(0, 5) <= t.start_time.slice(0, 5);
export const endMin = (t: Timetable) => toMin(t.end_time) + (overnight(t) ? 1440 : 0);
/** A clock time inside a session, in minutes from the session day's midnight: in an overnight session, times before the start are the next morning. */
export const sessionMinute = (t: Timetable | null | undefined, min: number) => (t && overnight(t) && min < toMin(t.start_time) ? min + 1440 : min);

/** Worked minutes; open sessions count up to now; a session's unpaid break is taken off when the person was there at its middle. */
export function workedMinutes(punches: Punch[], isToday: boolean, timetables: Timetable[] = []) {
  let total = 0;
  const now = nowMinutes();
  for (const p of punches.filter((x) => x.type === 'in')) {
    const out = punches.find((x) => x.type === 'out' && x.timetable_id === p.timetable_id && x.at > p.at);
    const start = minOf(p.at);
    let end = out ? minOf(out.at) : isToday ? now : null;
    if (end !== null && end < start) end += 1440; // past midnight
    if (end === null || end <= start) continue;
    let minutes = Math.floor(end - start);
    const t = timetables.find((x) => x.id === p.timetable_id);
    if (t?.break_minutes) {
      const middle = (toMin(t.start_time) + endMin(t)) / 2;
      if (start <= middle && end >= middle) minutes = Math.max(0, minutes - t.break_minutes);
    }
    total += minutes;
  }
  return total;
}

/** The working day a punch now belongs to: yesterday while its overnight session is still open, else today. `nowMin` counts from that day's midnight. */
export function currentWorkDay(c: Company, u: User) {
  const day = today();
  const now = nowMinutes();
  const y = addDays(day, -1);
  const yDay = dayInfo(c, u, y);
  if (yDay.working && yDay.timetables.some(overnight)) {
    const ps = punchesOn(c, u, y);
    const nx = nextAction(yDay, ps, now + 1440);
    if (nx?.open && nx.timetable && overnight(nx.timetable) && (nx.type === 'in' || ps.some((p) => p.timetable_id === nx.timetable!.id && p.type === 'in'))) {
      return { date: y, day: yDay, punches: ps, nowMin: now + 1440 };
    }
  }
  return { date: day, day: dayInfo(c, u, day), punches: punchesOn(c, u, day), nowMin: now };
}

export type Next = { type: 'in' | 'out'; timetable: Timetable | null; open: boolean; opensAt: number | null; closesAt: number | null; scheduledAt: number | null };

export function nextAction(day: DayInfo, punches: Punch[], nowMin = nowMinutes()): Next | null {
  if (!day.working) {
    const last = punches[punches.length - 1];
    return { type: last?.type === 'in' ? 'out' : 'in', timetable: null, open: true, opensAt: null, closesAt: null, scheduledAt: null };
  }
  const tts = day.timetables;
  for (let i = 0; i < tts.length; i++) {
    const t = tts[i];
    const start = toMin(t.start_time);
    const end = endMin(t);
    const nextStart = tts[i + 1] ? toMin(tts[i + 1].start_time) : 48 * 60;
    const hasIn = punches.find((p) => p.timetable_id === t.id && p.type === 'in');
    const hasOut = punches.find((p) => p.timetable_id === t.id && p.type === 'out');
    if (!hasIn) {
      if (nowMin <= end) return { type: 'in', timetable: t, open: nowMin >= start - t.checkin_opens_before, opensAt: start - t.checkin_opens_before, closesAt: end, scheduledAt: start };
      continue;
    }
    if (!hasOut && t.require_checkout) {
      const closes = Math.min(end + t.checkout_closes_after, Math.max(end, nextStart - 1));
      if (nowMin <= closes) return { type: 'out', timetable: t, open: true, opensAt: null, closesAt: closes, scheduledAt: end };
    }
  }
  return null;
}

export const PRESENT = ['present', 'late', 'early', 'incomplete', 'in_progress'];

export function classify(c: Company, u: User, date: string) {
  const now = today();
  const nowMin = nowMinutes();
  const day = dayInfo(c, u, date);
  const punches = punchesOn(c, u, date);
  const leave = leaveOn(c, u, date);
  const lt = leave ? c.leaveTypes.find((t) => t.id === leave.leave_type_id) : undefined;
  const ot = c.overtime.filter((o) => o.user_id === u.id && o.status === 'approved' && o.work_date === date).reduce((a, o) => a + o.minutes, 0);
  const site = (id: number | null) => c.sites.find((s) => s.id === id);
  const base = {
    date, scheduled: day.working, holiday: day.holiday, shift: day.shift?.name ?? null,
    leave: leave && lt ? { code: lt.code, name: lt.name, color: lt.color, part: leave.part, days_on_date: day.working ? (leave.part === 'full' ? 1 : leave.days) : 0 } : null,
    punches: punches.map((p) => ({ type: p.type, time: timeOf(p.at), status: p.status, timetable_id: p.timetable_id, site: site(p.location_id)?.code ?? site(p.location_id)?.name ?? null, source: p.source })),
    worked_minutes: workedMinutes(punches, date === now || date === addDays(now, -1), day.timetables),
    overtime_minutes: ot,
    late_count: punches.filter((p) => p.type === 'in' && p.status === 'late').length,
    late_minutes: punches.filter((p) => p.type === 'in' && p.status === 'late').reduce((a, p) => a + p.offset_minutes, 0),
    early_count: punches.filter((p) => p.type === 'out' && p.status === 'early').length,
    early_minutes: Math.abs(punches.filter((p) => p.type === 'out' && p.status === 'early').reduce((a, p) => a + p.offset_minutes, 0)),
    missing_punches: 0,
  };
  if (!day.working) return { status: punches.length ? 'rest_day_work' : day.reason === 'holiday' ? 'holiday' : day.reason === 'day_off' ? 'day_off' : day.reason === 'not_started' ? 'not_started' : 'weekend', ...base };
  if (leave && leave.part === 'full') return { status: 'leave', ...base };
  if (date > now) return { status: 'upcoming', ...base };
  const isToday = date === now;
  if (!punches.length) {
    if (isToday) {
      const first = day.timetables[0];
      return { status: first && nowMin < toMin(first.start_time) + first.late_grace_minutes ? 'not_yet' : 'absent', ...base };
    }
    return { status: leave ? 'leave' : 'absent', ...base };
  }
  let missing = 0;
  let open = false;
  // Minutes since this day's midnight (yesterday's overnight sessions run past today's).
  const rel = isToday ? nowMin : date === addDays(now, -1) ? nowMin + 1440 : Infinity;
  for (const t of day.timetables) {
    const end = endMin(t);
    const hasIn = punches.some((p) => p.timetable_id === t.id && p.type === 'in');
    const hasOut = punches.some((p) => p.timetable_id === t.id && p.type === 'out');
    const finished = rel > end + t.checkout_closes_after;
    const part = !!leave && leave.part !== 'full';
    if (!hasIn && (finished || rel > end) && !part) missing++;
    if (t.require_checkout && !hasOut) {
      if (finished && !part) missing++;
      else if (hasIn) open = true;
    }
  }
  base.missing_punches = missing;
  const status = open ? 'in_progress' : missing > 0 ? 'incomplete' : base.late_count > 0 ? 'late' : base.early_count > 0 ? 'early' : 'present';
  return { status, ...base };
}
export type DayRow = ReturnType<typeof classify>;

export function monthly(c: Company, u: User, month: string) {
  const now = today();
  const rows = range(`${month}-01`, monthEnd(month)).map((d) => classify(c, u, d));
  const past = rows.filter((r) => r.date <= now);
  const sched = past.filter((r) => r.scheduled);
  const byType: Record<string, number> = {};
  rows.filter((r) => r.leave).forEach((r) => (byType[r.leave!.code] = (byType[r.leave!.code] ?? 0) + r.leave!.days_on_date));
  const w = sched.length - past.filter((r) => r.status === 'leave').length;
  return {
    user: personRef(c, u),
    scheduled_days: rows.filter((r) => r.scheduled).length,
    working_days_to_date: sched.length,
    present_days: past.filter((r) => PRESENT.includes(r.status)).length,
    late_count: past.reduce((a, r) => a + r.late_count, 0),
    late_minutes: past.reduce((a, r) => a + r.late_minutes, 0),
    early_count: past.reduce((a, r) => a + r.early_count, 0),
    early_minutes: past.reduce((a, r) => a + r.early_minutes, 0),
    absent_days: past.filter((r) => r.status === 'absent').length,
    missing_punches: past.reduce((a, r) => a + r.missing_punches, 0),
    leave_days: Math.round(rows.reduce((a, r) => a + (r.leave?.days_on_date ?? 0), 0) * 100) / 100,
    leave_by_type: byType,
    holidays: rows.filter((r) => r.status === 'holiday').length,
    worked_minutes: past.reduce((a, r) => a + r.worked_minutes, 0),
    overtime_minutes: past.reduce((a, r) => a + r.overtime_minutes, 0),
    attendance_rate: w > 0 ? Math.round((sched.filter((r) => PRESENT.includes(r.status)).length / w) * 1000) / 1000 : null,
  };
}

export function personRef(c: Company, u: User) {
  return { id: u.id, employee_code: u.employee_code, name: u.name, position: u.position, department: c.departments.find((d) => d.id === u.department_id)?.name ?? null };
}

export function notify(c: Company, userIds: number[], kind: string, title: string, body: string, screen: string) {
  for (const id of new Set(userIds)) c.notices.unshift({ id: `n${nextId(c)}`, user_id: id, kind, data: { title, body, screen }, read: false, created_at: isoNow() });
}

/* ------------------------------------------------------------- HR sheet */
/** Mirrors ReportService::sheet(): a row per session with L/E/F codes, tallies and the score. */
export function sheet(c: Company, u: User, month: string) {
  const now = today();
  const nowMin = nowMinutes();
  const over = (date: string, t: Timetable, after = 0) => date < now || (date === now && nowMin > endMin(t) + after);
  const cell = (p: Punch | undefined, off: string, code: string, closed: boolean) => {
    if (!p) return closed ? 'F' : null;
    const approved = p.source === 'correction';
    if (p.status === off) return approved ? `${code}P` : code;
    return approved ? 'FP' : 'N';
  };
  const rows: { date: string; session: string; in: string | null; out: string | null; late: string | null; early: string | null; absent: boolean; reason: string | null }[] = [];
  const tally: Record<string, number> = { L: 0, LP: 0, E: 0, EP: 0, F: 0, FP: 0 };
  const leaveByType: Record<string, { code: string; name: string; days: number }> = {};
  let workingDays = 0;
  let sessionsPerDay = 0;
  for (const date of range(`${month}-01`, monthEnd(month))) {
    const day = dayInfo(c, u, date);
    const leave = leaveOn(c, u, date);
    const lt = leave ? c.leaveTypes.find((t) => t.id === leave.leave_type_id) : undefined;
    if (day.working) {
      sessionsPerDay = Math.max(sessionsPerDay, day.timetables.length);
      if (leave && lt) (leaveByType[lt.code] ??= { code: lt.code, name: lt.name, days: 0 }).days += leave.part === 'full' ? 1 : leave.days;
    }
    if (date > now) continue;
    if (day.reason === 'holiday') {
      for (const t of timetablesOf(c, shiftFor(c, u))) rows.push({ date, session: t.name, in: null, out: null, late: 'H', early: 'H', absent: false, reason: day.holiday });
      continue;
    }
    if (!day.working) continue;
    const full = !!leave && leave.part === 'full';
    if (!full && day.timetables.every((t) => over(date, t))) workingDays++;
    const punches = punchesOn(c, u, date);
    for (const t of day.timetables) {
      const pin = punches.find((p) => p.timetable_id === t.id && p.type === 'in');
      const pout = punches.find((p) => p.timetable_id === t.id && p.type === 'out');
      let late = full ? 'LV' : cell(pin, 'late', 'L', over(date, t));
      let early = full ? 'LV' : cell(pout, 'early', 'E', t.require_checkout && over(date, t, t.checkout_closes_after));
      if (leave && late === 'F' && early === 'F') late = early = 'LV';
      for (const code of [late, early]) if (code && code in tally) tally[code]++;
      const notes = [...new Set([pin?.note, pout?.note].filter(Boolean))].join(' · ');
      rows.push({
        date, session: t.name, in: pin ? timeOf(pin.at) : null, out: pout ? timeOf(pout.at) : null, late, early,
        absent: late === 'F' && (early === 'F' || early === null),
        reason: leave && lt ? `${lt.name}${leave.part !== 'full' ? ` ${leave.part.toUpperCase()}` : ''}` : notes || null,
      });
    }
  }
  const expected = workingDays * 2 * sessionsPerDay;
  return {
    user: { ...personRef(c, u), position: u.position }, month, rows, tally, working_days: workingDays, expected_punches: expected,
    score: expected > 0 ? Math.round(Math.max(0, 1 - (tally.L + tally.E + tally.F) / expected) * 1000) / 1000 : null,
    leave_by_type: Object.values(leaveByType).map((l) => ({ ...l, days: Math.round(l.days * 100) / 100 })),
  };
}
