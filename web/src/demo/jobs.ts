/**
 * The demo's job history, like the real API's `employment_history`: one period
 * per unit / position / role / shift / status, with when it took effect and why.
 */
import { addDays, today } from './clock';
import type { Company, User } from './model';

export type JobRow = {
  id: number; user_id: number; department_id: number | null; department_name: string | null; position: string | null; role: string;
  shift_id: number | null; shift_name: string | null; status: string; effective_from: string; effective_to: string | null;
  reason: string | null; changed_by: { id: number; name: string } | null; recorded_at: string;
};
const TRACKED = ['department_id', 'position', 'role', 'shift_id', 'status'] as const;

function snapshot(c: Company, u: User) {
  return {
    department_id: u.department_id, department_name: c.departments.find((d) => d.id === u.department_id)?.name ?? null, position: u.position,
    role: u.role, shift_id: u.shift_id, shift_name: c.shifts.find((s) => s.id === u.shift_id)?.name ?? null, status: u.status,
  };
}

/** Everyone gets an opening period (from their hire date) the first time history is read. */
export function jobsOf(c: Company): JobRow[] {
  if (!c.jobs) {
    c.jobs = c.users.map((u, i) => ({ id: i + 1, user_id: u.id, ...snapshot(c, u), effective_from: u.hire_date ?? today(), effective_to: null, reason: null, changed_by: null, recorded_at: `${u.hire_date ?? today()}T09:00:00+07:00` }));
  }
  return c.jobs;
}

export const jobStart = (c: Company, u: User) => jobsOf(c).filter((j) => j.user_id === u.id && j.effective_to === null).map((j) => j.effective_from).sort().pop() ?? null;

/** Before a change: returns a function that records the new period once the person is saved. */
export function trackJob(c: Company, u: User, from: string | null, reason: string | null, actor: User | null) {
  const before = TRACKED.map((k) => JSON.stringify(u[k])).join('|');
  return () => {
    if (TRACKED.map((k) => JSON.stringify(u[k])).join('|') === before) return;
    const rows = jobsOf(c);
    const start = from ?? today();
    const open = rows.filter((j) => j.user_id === u.id && j.effective_to === null).sort((a, b) => a.effective_from.localeCompare(b.effective_from)).pop();
    const row = { ...snapshot(c, u), reason, changed_by: actor ? { id: actor.id, name: actor.name } : null, recorded_at: `${today()}T${new Date().toISOString().slice(11, 19)}+07:00` };
    if (open && start <= open.effective_from) return void Object.assign(open, row);
    if (open) open.effective_to = addDays(start, -1);
    rows.push({ id: rows.length + 1, user_id: u.id, effective_from: start, effective_to: null, ...row });
  };
}
