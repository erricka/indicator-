import { addDays, dow, isoAt, isoNow, nowMinutes, range, toMin, today } from './clock';
import type { Company, Holiday, Role, Settings, State, Tenant, User } from './model';

const KH_2026: [string, string, string][] = [
  ['2026-01-01', "New Year's Day", 'ទិវាបុណ្យចូលឆ្នាំសកល'], ['2026-01-07', 'Victory over Genocide Day', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'],
  ['2026-03-08', "International Women's Day", 'ទិវានារីអន្តរជាតិ'], ['2026-04-14', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី ប្រពៃណីជាតិ'],
  ['2026-04-15', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី ប្រពៃណីជាតិ'], ['2026-04-16', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី ប្រពៃណីជាតិ'],
  ['2026-05-01', 'Labour Day', 'ទិវាពលកម្មអន្តរជាតិ'], ['2026-05-05', 'Royal Ploughing Ceremony', 'ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល'],
  ['2026-05-14', "King Sihamoni's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម'], ['2026-06-18', "Queen Mother's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម សម្តេចព្រះមហាក្សត្រី'],
  ['2026-09-24', 'Constitution Day', 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ'], ['2026-10-10', 'Pchum Ben', 'ពិធីបុណ្យភ្ផុំបិណ្ឌ'], ['2026-10-11', 'Pchum Ben', 'ពិធីបុណ្យភ្ផុំបិណ្ឌ'],
  ['2026-10-12', 'Pchum Ben', 'ពិធីបុណ្យភ្ផុំបិណ្ឌ'], ['2026-10-15', "Commemoration Day of the King's Father", 'ព្រះរាជពិធីគោរពព្រះវិញ្ញាណក្ខន្ធ'],
  ['2026-10-29', 'Coronation Day of King Sihamoni', 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ'], ['2026-11-09', 'National Independence Day', 'ទិវាបុណ្យឯករាជ្យជាតិ'],
  ['2026-11-23', 'Water Festival', 'ពិធីបុណ្យអុំទូក'], ['2026-11-24', 'Water Festival', 'ពិធីបុណ្យអុំទូក'], ['2026-11-25', 'Water Festival', 'ពិធីបុណ្យអុំទូក'],
  ['2026-12-29', 'Cambodia Peace Day', 'ទិវាសន្តិភាពនៅកម្ពុជា'],
];
/** Fixed-date holidays for other years (lunar ones vary, so they are left for the admin to import). */
const KH_FIXED: [string, string, string][] = KH_2026.filter(([d, n]) => !['Khmer New Year', 'Pchum Ben', 'Water Festival', 'Royal Ploughing Ceremony'].includes(n) || d === '').map(([d, n, l]) => [d.slice(5), n, l]);

export function holidaysFor(year: number, startId = 1): Holiday[] {
  const rows = year === 2026 ? KH_2026 : KH_FIXED.map(([md, n, l]) => [`${year}-${md}`, n, l] as [string, string, string]);
  return rows.map(([date, name, local_name], i) => ({ id: startId + i, date, name, local_name, type: 'public', source: 'import', active: true }));
}

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  weekend_days: [0, 6], checkin_verification: 'gps_or_ip', max_gps_accuracy_meters: 50, leave_reset_basis: 'calendar_year', require_selfie: false,
  allowed_modes: ['office', 'remote', 'field'], telegram_bot_token: null, telegram_chat_id: null, telegram_events: [], holidays_auto_import: true,
};

/** A new company the way the API provisions one: defaults plus admin accounts. */
export function blankCompany(admins: { name: string; employee_code: string; email: string | null; password: string }[]): Company {
  const year = Number(today().slice(0, 4));
  const users: User[] = admins.map((a, i) => ({
    id: i + 1, employee_code: a.employee_code, name: a.name, email: a.email, phone: null, password: a.password, role: 'admin', department_id: 1,
    position: 'Administrator', shift_id: null, hire_date: today(), status: 'active', language: 'en', attendance_rules: {}, location_ids: [], must_change_password: true, last_login_at: null,
  }));
  return {
    users,
    departments: [{ id: 1, name: 'Head Office', code: 'HQ', kind: 'branch', parent_id: null, head_user_id: users[0]?.id ?? null, default_shift_id: null, location_ids: [] }],
    timetables: [
      { id: 1, name: 'Morning', start_time: '08:00:00', end_time: '12:00:00', checkin_opens_before: 60, late_grace_minutes: 10, checkout_closes_after: 240, require_checkout: true },
      { id: 2, name: 'Afternoon', start_time: '13:00:00', end_time: '17:00:00', checkin_opens_before: 60, late_grace_minutes: 10, checkout_closes_after: 240, require_checkout: true },
    ],
    shifts: [{ id: 1, name: 'Standard 08:00–17:00', color: '#2F6BFF', is_default: true, timetable_ids: [1, 2] }],
    holidays: [...holidaysFor(year - 1, 1), ...holidaysFor(year, 100), ...holidaysFor(year + 1, 200)].filter((h, i, a) => a.findIndex((x) => x.date === h.date) === i),
    sites: [],
    punches: [], leaves: [], corrections: [], overtime: [], roster: [], notices: [], audits: [],
    leaveTypes: [
      { id: 1, name: 'Annual leave', code: 'annual', days_per_year: 18, is_paid: true, requires_attachment: false, color: '#10B981', active: true, position: 0 },
      { id: 2, name: 'Sick leave', code: 'sick', days_per_year: 7, is_paid: true, requires_attachment: false, color: '#F59E0B', active: true, position: 1 },
      { id: 3, name: 'Special leave', code: 'special', days_per_year: 90, is_paid: true, requires_attachment: true, color: '#8B5CF6', active: true, position: 2 },
      { id: 4, name: 'Unpaid leave', code: 'unpaid', days_per_year: 30, is_paid: false, requires_attachment: false, color: '#64748B', active: true, position: 3 },
    ],
    correctionTypes: [
      { id: 1, name: 'Normal (on site)', code: 'normal', requires_attachment: false, active: true },
      { id: 2, name: 'Forgot to punch', code: 'forget', requires_attachment: false, active: true },
      { id: 3, name: 'Device or GPS problem', code: 'device', requires_attachment: false, active: true },
    ],
    settings: { ...DEFAULT_SETTINGS },
    entitlements: {},
    seq: 1000,
  };
}

const PEOPLE: [string, string, string][] = [
  ['Sokha Kim', 'Operations Officer', 'OPS'], ['Dara Chan', 'Operations Manager', 'OPS'], ['Sreymom Heng', 'Logistics Assistant', 'OPS'],
  ['Vibol Phan', 'Driver', 'OPS'], ['Chenda Ly', 'Accountant (Head)', 'FIN'], ['Rithy Sok', 'Cashier', 'FIN'],
  ['Bopha Keo', 'Sales Executive (Head)', 'SAL'], ['Visal Meas', 'Sales Executive', 'SAL'], ['Sophea Nhem', 'Marketing Officer', 'SAL'],
  ['Kosal Ouk', 'Developer (Head)', 'IT'], ['Malis Chea', 'IT Support', 'IT'], ['Piseth Tep', 'Receptionist (Head)', 'SR-FD'],
  ['Nary Seng', 'Guest Relations', 'SR-FD'], ['Vannak Pich', 'Security', 'SR-FD'],
];
const HEADS = ['Dara Chan', 'Chenda Ly', 'Bopha Keo', 'Kosal Ouk', 'Piseth Tep'];

export function demoState(): State {
  const random = rng(Number(today().replace(/-/g, '')));
  const rand = (a: number, b: number) => Math.floor(random() * (b - a + 1)) + a;
  const now = today();
  const nowMin = nowMinutes();
  const c = blankCompany([
    { name: 'Chantha Mao', employee_code: 'ADMIN1', email: 'chantha@angkor-trading.test', password: 'demo1234' },
    { name: 'Ratana Vong', employee_code: 'ADMIN2', email: 'ratana@angkor-trading.test', password: 'demo1234' },
    { name: 'Samnang Yim', employee_code: 'ADMIN3', email: 'samnang@angkor-trading.test', password: 'demo1234' },
  ]);
  c.users.forEach((u, i) => Object.assign(u, { must_change_password: false, position: ['HR Manager', 'Finance Director', 'General Manager'][i], hire_date: '2021-03-01', last_login_at: isoNow() }));
  c.sites = [
    { id: 1, name: 'KHCOLO Office', code: 'KHC', address: 'Phnom Penh', kind: 'circle', latitude: 11.5991759, longitude: 104.8754808, radius_meters: 150, polygon: null, ip_ranges: ['203.0.113.0/24'], active: true, qr: 'khatt:1:7f3a91c2b4d05e6f8a9b0c1d' },
    { id: 2, name: 'Siem Reap Branch', code: 'SR', address: 'Sivatha Blvd, Siem Reap', kind: 'circle', latitude: 13.3633, longitude: 103.8564, radius_meters: 120, polygon: null, ip_ranges: [], active: true, qr: 'khatt:2:a1b2c3d4e5f60718293a4b5c' },
  ];
  c.departments = [
    { id: 1, name: 'Head Office', code: 'HQ', kind: 'branch', parent_id: null, head_user_id: 1, default_shift_id: null, location_ids: [1] },
    { id: 2, name: 'Operations', code: 'OPS', kind: 'department', parent_id: 1, head_user_id: null, default_shift_id: null, location_ids: [1] },
    { id: 3, name: 'Finance', code: 'FIN', kind: 'department', parent_id: 1, head_user_id: null, default_shift_id: null, location_ids: [1] },
    { id: 4, name: 'Sales & Marketing', code: 'SAL', kind: 'department', parent_id: 1, head_user_id: null, default_shift_id: null, location_ids: [1] },
    { id: 5, name: 'IT', code: 'IT', kind: 'department', parent_id: 1, head_user_id: null, default_shift_id: null, location_ids: [1] },
    { id: 6, name: 'Siem Reap Branch', code: 'SR', kind: 'branch', parent_id: 1, head_user_id: null, default_shift_id: null, location_ids: [2] },
    { id: 7, name: 'Front Desk', code: 'SR-FD', kind: 'team', parent_id: 6, head_user_id: null, default_shift_id: null, location_ids: [2] },
  ];
  const deptId = (code: string) => c.departments.find((d) => d.code === code)!.id;
  PEOPLE.forEach(([name, position, dept], i) => {
    const role: Role = HEADS.includes(name) ? 'supervisor' : 'staff';
    c.users.push({
      id: 4 + i, employee_code: `KH-${String(241 + i).padStart(4, '0')}`, name, email: `${name.toLowerCase().replace(' ', '.')}@angkor-trading.test`,
      phone: `+855 12 ${rand(100, 999)} ${rand(100, 999)}`, password: 'demo1234', role, department_id: deptId(dept), position, shift_id: null,
      hire_date: addDays(now, -rand(150, 1800)), status: 'active', language: 'en', attendance_rules: {}, location_ids: [],
      must_change_password: false, last_login_at: isoAt(addDays(now, -rand(0, 3)), rand(420, 1000)),
    });
  });
  const byName = (n: string) => c.users.find((u) => u.name === n)!;
  for (const [code, head] of [['OPS', 'Dara Chan'], ['FIN', 'Chenda Ly'], ['SAL', 'Bopha Keo'], ['IT', 'Kosal Ouk'], ['SR-FD', 'Piseth Tep'], ['SR', 'Piseth Tep']]) {
    c.departments.find((d) => d.code === code)!.head_user_id = byName(head).id;
  }
  c.users.filter((u) => u.role === 'admin').forEach((u) => (u.department_id = 1));

  // Working days around today, for requests.
  const isWork = (d: string) => ![0, 6].includes(dow(d)) && !c.holidays.some((h) => h.date === d);
  const past = range(addDays(now, -40), addDays(now, -1)).filter(isWork).reverse();
  const ahead = range(addDays(now, 1), addDays(now, 45)).filter(isWork);
  let id = 1;
  const created = (d: string) => isoAt(addDays(d, -3), 8 * 60 + 40);
  const leave = (name: string, type: number, start: string, end: string, reason: string, status: 'approved' | 'pending' | 'rejected', part: 'full' | 'am' | 'pm' = 'full', note: string | null = null) => {
    const u = byName(name);
    const head = c.departments.find((d) => d.id === u.department_id)?.head_user_id ?? 1;
    const days = part === 'full' ? range(start, end).filter(isWork).length : 0.5;
    c.leaves.push({ id: id++, user_id: u.id, leave_type_id: type, start_date: start, end_date: end, part, start_time: null, end_time: null, days, reason, has_attachment: false,
      status, approver_id: head, decided_by: status === 'pending' ? null : head, decided_at: status === 'pending' ? null : isoAt(addDays(start, -2), 570), response_note: note, created_at: created(start) });
  };
  leave('Sreymom Heng', 1, past[5], past[4], 'Family visit in Battambang', 'approved', 'full', 'Have a good trip');
  leave('Visal Meas', 2, past[9], past[9], 'Fever', 'approved');
  leave('Rithy Sok', 1, past[13], past[13], 'Bank appointment', 'approved', 'am');
  leave('Malis Chea', 1, past[7], past[7], 'Moving house', 'rejected', 'full', 'Server migration that day — please pick another date');
  if (isWork(now)) {
    leave('Sophea Nhem', 1, now, now, 'Wedding of a cousin', 'approved');
    leave('Kosal Ouk', 2, now, now, 'Dentist', 'approved', 'pm');
  }
  leave('Sokha Kim', 1, ahead[5], ahead[7], 'Trip to Kampot', 'pending');
  leave('Bopha Keo', 1, ahead[2], ahead[2], 'Parent-teacher meeting', 'pending', 'am');
  leave('Nary Seng', 3, ahead[10], ahead[14], 'Wedding', 'pending');
  leave('Vibol Phan', 4, ahead[3], ahead[3], 'Personal matters', 'pending');

  c.roster.push({ id: 1, user_id: byName('Vannak Pich').id, department_id: null, start_date: past[2], end_date: past[2], kind: 'day_off', shift_id: null, note: 'Worked the weekend event', created_by: byName('Piseth Tep').id });

  // A month of punches.
  const lateTakers = [byName('Vibol Phan').id, byName('Visal Meas').id];
  let pid = 1;
  for (const u of c.users) {
    for (const d of range(addDays(now, -35), now)) {
      if (!isWork(d) || (u.name === 'Vannak Pich' && d === past[2])) continue;
      const onLeave = c.leaves.some((l) => l.user_id === u.id && l.status === 'approved' && l.part === 'full' && l.start_date <= d && l.end_date >= d);
      if (onLeave || random() < 0.03) continue;
      const halfLeave = c.leaves.find((l) => l.user_id === u.id && l.status === 'approved' && l.part !== 'full' && l.start_date === d);
      const site = u.department_id === 7 || u.department_id === 6 ? c.sites[1] : c.sites[0];
      const lateChance = lateTakers.includes(u.id) ? 0.2 : 0.03;
      for (const t of c.timetables) {
        if (halfLeave && ((halfLeave.part === 'am' && t.id === 1) || (halfLeave.part === 'pm' && t.id === 2))) continue;
        const start = toMin(t.start_time);
        const end = toMin(t.end_time);
        const inMin = start + (random() < lateChance ? rand(11, 38) : rand(-18, 6)) + random();
        const outMin = end + (random() < 0.015 ? -rand(10, 45) : rand(0, 14)) + random();
        for (const [type, at, sched] of [['in', inMin, start], ['out', outMin, end]] as const) {
          if (d === now && at > nowMin) continue;
          if (type === 'out' && d !== now && random() < 0.015) continue;
          const offset = Math.round(at - sched);
          c.punches.push({
            id: pid++, user_id: u.id, work_date: d, timetable_id: t.id, type, at: isoAt(d, at), offset_minutes: offset,
            status: type === 'in' ? (offset > t.late_grace_minutes ? 'late' : 'normal') : offset < 0 ? 'early' : 'normal',
            mode: 'office', source: 'app', verified_by: random() < 0.8 ? 'gps' : 'ip', latitude: site.latitude! + (random() - 0.5) / 900, longitude: site.longitude! + (random() - 0.5) / 900,
            accuracy: rand(4, 22), ip: `203.0.113.${rand(10, 250)}`, location_id: site.id, distance_meters: rand(3, 90), has_selfie: false, note: null,
          });
        }
      }
    }
  }
  // Keep Sokha (the demo staff account) checked in only up to the current session, so the phone has something to do.
  const sokha = byName('Sokha Kim').id;
  c.punches = c.punches.filter((p) => !(p.user_id === sokha && p.work_date === now && (p.type === 'out' ? p.at >= isoAt(now, nowMin - 1) : false)));
  if (nowMin >= 13 * 60) c.punches = c.punches.filter((p) => !(p.user_id === sokha && p.work_date === now && p.timetable_id === 2));
  else if (nowMin >= 8 * 60) c.punches = c.punches.filter((p) => !(p.user_id === sokha && p.work_date === now && p.timetable_id === 1 && p.type === 'out'));

  let cid = 1;
  for (const [name, back, type, time, kind, reason] of [['Dara Chan', 1, 'in', '07:55', 2, 'Forgot to clock in, was at the warehouse gate'], ['Piseth Tep', 2, 'out', '17:05', 1, 'Phone battery died before checkout'], ['Chenda Ly', 4, 'in', '07:50', 1, 'Visited the bank on the way (on-site)']] as const) {
    const u = byName(name);
    const head = c.departments.find((d) => d.id === u.department_id)!.head_user_id;
    c.corrections.push({ id: cid++, user_id: u.id, work_date: past[back], timetable_id: type === 'in' ? 1 : 2, punch_type: type, requested_time: time, correction_type_id: kind, reason, has_attachment: name === 'Dara Chan', punch_id: null,
      status: 'pending', approver_id: head === u.id ? 1 : head, decided_by: null, decided_at: null, response_note: null, created_at: isoAt(addDays(past[back], 1), 545) });
  }
  let oid = 1;
  for (const [name, back, s, e, reason, status] of [['Kosal Ouk', 0, '17:00', '20:30', 'Production deploy', 'pending'], ['Dara Chan', 1, '17:00', '19:00', 'Stock count', 'pending'], ['Bopha Keo', 4, '17:00', '18:30', 'Client dinner prep', 'approved']] as const) {
    const u = byName(name);
    c.overtime.push({ id: oid++, user_id: u.id, work_date: past[back], start_time: s, end_time: e, minutes: toMin(e) - toMin(s), reason, status, approver_id: 1, decided_by: status === 'approved' ? 1 : null, decided_at: status === 'approved' ? isoAt(addDays(past[back], 1), 600) : null, response_note: null, created_at: isoAt(addDays(past[back], 1), 520) });
  }
  // Notifications people would already have.
  let nid = 1;
  const notify = (user: number, kind: string, title: string, body: string, screen: string, read = false, at = isoAt(addDays(now, -1), 900)) => c.notices.push({ id: `n${nid++}`, user_id: user, kind, data: { title, body, screen }, read, created_at: at });
  notify(sokha, 'announcement', 'Office closed for Water Festival', 'Enjoy the holiday! The office reopens on Thursday.', 'notifications', true, isoAt(addDays(now, -9), 600));
  notify(sokha, 'leave.approved', 'Leave approved', 'Dara Chan approved your annual leave.', 'leave', true, isoAt(addDays(now, -20), 610));
  notify(byName('Dara Chan').id, 'leave.submitted', 'New leave request', 'Sokha Kim: annual leave, 3 days', 'leave');
  notify(byName('Dara Chan').id, 'leave.submitted', 'New leave request', 'Vibol Phan: unpaid leave, 1 day', 'leave');
  notify(1, 'corrections.submitted', 'Missed punch to review', 'Dara Chan forgot to clock in', 'corrections');
  // Earlier admin changes, so the audit log has history.
  const admin = c.users[0];
  const who = (u: { id: number; name: string }) => ({ id: u.id, name: u.name });
  const person = (n: string) => { const u = byName(n); return { type: 'employee', id: String(u.id), label: `${u.name} (${u.employee_code})` }; };
  const yearHolidays = c.holidays.filter((h) => h.date.startsWith(now.slice(0, 4))).length;
  c.changes = ([
    [-9, 580, admin, 'announcement.sent', null, null, { title: 'Office closed for Water Festival', body: 'Enjoy the holiday! The office reopens on Thursday.', department_ids: null, sent_to: c.users.length }],
    [-6, 605, admin, 'holidays.imported', null, null, { year: Number(now.slice(0, 4)), country_code: 'KH', imported: yearHolidays }],
    [-4, 860, admin, 'setting.updated', { type: 'setting', id: 'max_gps_accuracy_meters', label: 'max_gps_accuracy_meters' }, { value: 100 }, { value: 50 }],
    [-3, 670, admin, 'employee.updated', person('Sokha Kim'), { position: 'Operations Assistant' }, { position: 'Operations Officer' }],
    [-2, 1005, byName('Dara Chan'), 'employee.updated', person('Sreymom Heng'), { phone: null }, { phone: '+855 12 345 678' }],
    [-1, 510, admin, 'site.updated', { type: 'site', id: '1', label: 'KHCOLO Office' }, { radius_meters: 200 }, { radius_meters: 150 }],
  ] as const).map(([d, min, actor, action, subject, before, after], i) => ({
    id: i + 1, at: isoAt(addDays(now, d), min), actor: who(actor), action, subject: subject ? { ...subject } : null,
    before: before ? { ...before } : null, after: after ? { ...after } : null, ip: '203.0.113.24',
  })).reverse();
  // Job history: everyone from their hire date; Sokha was promoted three days ago.
  c.jobs = c.users.map((u, i) => ({
    id: i + 1, user_id: u.id, department_id: u.department_id, department_name: c.departments.find((d) => d.id === u.department_id)?.name ?? null,
    position: u.position, role: u.role, shift_id: u.shift_id, shift_name: null, status: u.status, effective_from: u.hire_date ?? now, effective_to: null,
    reason: null, changed_by: null, recorded_at: `${u.hire_date ?? now}T09:00:00+07:00`,
  }));
  const sokhaJob = c.jobs.find((j) => j.user_id === sokha)!;
  c.jobs.push({ ...sokhaJob, id: c.jobs.length + 1, effective_from: addDays(now, -3), reason: 'Promotion after the yearly review', changed_by: { id: admin.id, name: admin.name }, recorded_at: isoAt(addDays(now, -3), 670) });
  Object.assign(sokhaJob, { position: 'Operations Assistant', effective_to: addDays(now, -4) });
  c.seq = 5000;

  const year = new Date().getUTCFullYear();
  const tenant = (code: string, name: string, plan: string, created: number, extra: Partial<Tenant> = {}): Tenant => ({
    id: `t-${code}`, name, code, status: 'active', timezone: 'Asia/Phnom_Penh', country_code: 'KH', contact_name: null, contact_email: null, plan,
    max_employees: plan === 'starter' ? 25 : plan === 'business' ? 100 : null, max_admins: 3, expires_at: `${year + 1}-06-30`, created_at: isoAt(addDays(now, -created), 600), ...extra,
  });
  return {
    version: 3,
    generatedFor: now,
    owner: { id: 1, name: 'Platform Owner', email: 'owner@khcolo.app', password: 'demo1234' },
    tenants: [
      tenant('demo', 'Angkor Trading Co., Ltd.', 'business', 120, { contact_name: 'Chantha Mao', contact_email: 'hr@angkor-trading.test' }),
      tenant('mekong', 'Mekong Logistics', 'starter', 40, { contact_name: 'Srey Leak', contact_email: 'admin@mekong.test' }),
      tenant('bayon-hotel', 'Bayon Boutique Hotel', 'enterprise', 12, { contact_name: 'Rotha Prak' }),
      tenant('lotus-cafe', 'Lotus Café Group', 'starter', 200, { status: 'suspended', expires_at: addDays(now, -5) }),
    ],
    platformLog: [
      ['angkor-dental', 'company.create_failed', -3, null, { name: 'Angkor Dental Clinic', code: 'angkor-dental', error: 'Could not create the database: no space left on device' }],
      ['lotus-cafe', 'company.updated', -5, { status: 'active' }, { status: 'suspended' }],
      ['bayon-hotel', 'company.created', -12, null, { name: 'Bayon Boutique Hotel', code: 'bayon-hotel', plan: 'enterprise', admins: ['ADMIN1', 'ADMIN2', 'ADMIN3'] }],
      ['mekong', 'company.created', -40, null, { name: 'Mekong Logistics', code: 'mekong', plan: 'starter', admins: ['ADMIN1', 'ADMIN2', 'ADMIN3'] }],
      ['demo', 'company.created', -120, null, { name: 'Angkor Trading Co., Ltd.', code: 'demo', plan: 'business', admins: ['ADMIN1', 'ADMIN2', 'ADMIN3'] }],
      ['lotus-cafe', 'company.created', -200, null, { name: 'Lotus Café Group', code: 'lotus-cafe', plan: 'starter', admins: ['ADMIN1', 'ADMIN2', 'ADMIN3'] }],
    ].map(([code, action, d, before, after], i) => ({
      id: 6 - i, at: isoAt(addDays(now, d as number), 600), actor: { id: 1, name: 'Platform Owner' }, tenant_id: `t-${code}`, action: action as string,
      subject: { type: 'company', id: `t-${code}`, label: `${String((after as { name?: string } | null)?.name ?? 'Lotus Café Group')} (${code})` },
      before: before as Record<string, unknown> | null, after: after as Record<string, unknown> | null, ip: '203.0.113.24',
    })),
    companies: {
      demo: c,
      mekong: blankCompany([0, 1, 2].map((i) => ({ name: `Mekong Admin ${i + 1}`, employee_code: `ADMIN${i + 1}`, email: null, password: 'demo1234' }))),
      'bayon-hotel': blankCompany([0, 1, 2].map((i) => ({ name: `Bayon Admin ${i + 1}`, employee_code: `ADMIN${i + 1}`, email: null, password: 'demo1234' }))),
      'lotus-cafe': blankCompany([0, 1, 2].map((i) => ({ name: `Lotus Admin ${i + 1}`, employee_code: `ADMIN${i + 1}`, email: null, password: 'demo1234' }))),
    },
  };
}
