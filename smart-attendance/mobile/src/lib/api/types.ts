/**
 * Types for the KHCOLO Atten API (Laravel, /api/v1). Geo types are shared with
 * the map and geofence helpers.
 */

/** Ways an office punch can be proven (see the company's check-in settings). */
export type CheckinMethod = 'gps' | 'ip' | 'qr';

export type GeoPoint = { latitude: number; longitude: number };

/** A round geofence: a centre point and a radius in metres. */
export type CircleArea = { id: string; name: string; address?: string; kind: 'circle'; center: GeoPoint; radiusMeters: number };
/** A polygon geofence, for sites that are not round. */
export type PolygonArea = { id: string; name: string; address?: string; kind: 'polygon'; points: GeoPoint[] };
export type AllowedArea = CircleArea | PolygonArea;

export type WorkMode = 'office' | 'remote' | 'field';

/** A GPS reading sent with every check-in / check-out. */
export type LocationFix = GeoPoint & { accuracy: number | null; mocked: boolean; timestamp: number };

export type Role = 'admin' | 'supervisor' | 'staff';

export type Tenant = { id: string; name: string; code: string; timezone: string; country_code: string };

export type Me = {
  id: number; employee_code: string; name: string; email: string | null; phone: string | null; role: Role; permissions: string[];
  department: { id: number; name: string } | null; position: string | null; hire_date: string | null; language: 'en' | 'km';
  avatar_url: string | null; must_change_password: boolean;
};

export type PunchSummary = {
  id: number; type: 'in' | 'out'; at: string; status: string; offset_minutes: number; mode: WorkMode; source: string;
  verified_by: string | null; location: number | null; distance_meters: number | null;
};

export type Session = { timetable_id: number; name: string; start: string; end: string; overnight?: boolean; in: PunchSummary | null; out: PunchSummary | null };

export type Site = {
  id: number; name: string; address: string | null; kind: 'circle' | 'polygon'; latitude: number | null; longitude: number | null;
  radius_meters: number; polygon: GeoPoint[] | null;
};

export type Today = {
  date: string; working: boolean; reason: string | null; holiday: string | null; shift: { id: number; name: string } | null;
  sessions: Session[]; extra_punches: PunchSummary[];
  next: { type: 'in' | 'out'; timetable_id: number | null; label: string; open: boolean; opens_at: string | null; closes_at: string | null; scheduled_at: string | null; requires_reason?: boolean; late_minutes?: number } | null;
  worked_minutes: number;
  rules: { verification: 'gps' | 'ip' | 'gps_or_ip' | 'gps_and_ip' | 'qr'; methods?: CheckinMethod[]; require_all?: boolean; allowed_modes: WorkMode[]; assigned_mode?: WorkMode | null; require_selfie: boolean; max_gps_accuracy_meters: number };
  locations: Site[]; server_time: string; timezone: string;
};

export type DayStatus =
  | 'present' | 'late' | 'early' | 'incomplete' | 'in_progress' | 'absent' | 'not_yet' | 'leave' | 'holiday' | 'weekend' | 'day_off' | 'rest_day_work' | 'upcoming' | 'not_started';

export type DayPunch = { type: 'in' | 'out'; time: string; status: string; timetable_id: number | null; site: string | null; source: string; mode?: WorkMode; reason?: string | null };
export type Day = {
  date: string; status: DayStatus; scheduled: boolean; holiday: string | null; shift: string | null;
  leave: { code: string; name: string; color: string | null; part: string; days_on_date: number } | null;
  punches: DayPunch[]; worked_minutes: number; overtime_minutes: number; late_count: number; late_minutes: number;
  early_count: number; early_minutes: number; missing_punches: number;
};
export type MonthSummary = {
  scheduled_days: number; working_days_to_date: number; present_days: number; late_count: number; late_minutes: number; early_count: number;
  absent_days: number; missing_punches: number; leave_days: number; holidays: number; worked_minutes: number; overtime_minutes: number; attendance_rate: number | null;
};

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
type People = {
  user: { id: number; name: string; employee_code: string; position: string | null } | null; approver: { id: number; name: string } | null;
  decided_by: { id: number; name: string } | null; status: RequestStatus; decided_at: string | null; response_note: string | null; created_at: string;
};
export type LeaveRequest = People & {
  id: number; type: { id: number; name: string; code: string; color: string | null }; start_date: string; end_date: string;
  part: 'full' | 'am' | 'pm' | 'time'; start_time: string | null; end_time: string | null; days: number; reason: string; has_attachment: boolean;
  // Whose answer a pending request waits for, and the head's approval when HR decides last.
  waiting_for?: 'substitute' | 'head' | 'hr' | null; head_approval?: { name: string | null; at: string | null; note: string | null } | null;
  // The colleague covering while the person is away: they accept before the request goes on.
  substitute?: { id: number; name: string | null; status: 'pending' | 'accepted' | 'declined' | null; note: string | null; at: string | null } | null;
};
export type Colleague = { id: number; name: string; employee_code: string; position: string | null; department: string | null; same_unit: boolean };

/**
 * What a pending leave request waits on, when it is not simply the head:
 * the substitute ("Waiting for X to accept covering", or their decline) or HR.
 */
export function hrWaitText(r: Pick<LeaveRequest, 'status' | 'waiting_for' | 'head_approval' | 'substitute'>, tr: (s: string, v?: Record<string, string | number>) => string): string | null {
  if (r.status !== 'pending') return null;
  if (r.waiting_for === 'substitute' && r.substitute) {
    const name = r.substitute.name ?? '';
    return r.substitute.status === 'declined'
      ? tr('{name} cannot cover', { name }) + (r.substitute.note ? `: “${r.substitute.note}”` : '')
      : tr('Waiting for {name} to accept covering', { name });
  }
  if (r.waiting_for !== 'hr') return null;
  return r.head_approval?.name ? tr('Approved by {name} · waiting for HR', { name: r.head_approval.name }) : tr('Waiting for HR approval');
}
export type Correction = People & {
  id: number; work_date: string; session: string | null; timetable_id: number | null; punch_type: 'in' | 'out'; requested_time: string;
  type: { id: number; name: string; code: string } | null; reason: string; has_attachment: boolean;
};
export type Overtime = People & { id: number; work_date: string; start_time: string; end_time: string; minutes: number; reason: string };
export type Paged<T> = { data: T[]; meta: { total: number; current_page: number; last_page: number } };

export type LeaveType = { id: number; name: string; code: string; color: string | null; days_per_year: number; is_paid: boolean; requires_attachment: boolean; active: boolean };
export type CorrectionType = { id: number; name: string; code: string; requires_attachment: boolean; active: boolean };
export type Balance = {
  balance_id: number; leave_type_id: number; name: string; code: string; color: string | null; is_paid: boolean; requires_attachment: boolean;
  period_start: string; period_end: string; entitled: number; used: number; pending: number; remaining: number;
};
export type Timetable = { id: number; name: string; start_time: string; end_time: string };
export type Notice = { id: string; kind: string; data: { title: string; body: string; screen?: string; [k: string]: unknown }; read: boolean; created_at: string };
export type TeamMember = {
  id: number; name: string; employee_code: string; position: string | null; department: string | null;
  today: { status?: DayStatus; punches?: DayPunch[]; worked_minutes?: number; leave?: Day['leave']; holiday?: string | null };
};

// --- HR (admins and supervisors) -------------------------------------------
export type PersonRef = { id: number; name: string; employee_code: string; position: string | null; department: string | null };
export type DayRow = { user: PersonRef; status: DayStatus; punches: DayPunch[]; holiday: string | null; leave: Day['leave']; worked_minutes: number };
export type Dashboard = {
  date: string;
  totals: { active_employees: number; attended: number; late: number; on_leave: number; absent: number; not_yet: number; holiday: number; day_off: number };
  attendance: DayRow[];
  away: DayRow[];
};
export type Employee = Omit<Me, 'department'> & {
  department: { id: number; name: string } | null; department_id: number | null; shift_id: number | null;
  status: 'active' | 'inactive'; last_login_at: string | null;
};
export type GridRow = { user: PersonRef; days: Day[] };

/** One change to a leave balance (`GET /leave/balances/{id}/history`). */
export type LeaveLedgerRow = {
  id: number; at: string; kind: 'grant' | 'adjustment' | 'policy' | 'use' | 'return' | 'opening' | 'opening_use'; days: number; remaining_after: number;
  reason: string | null; actor: { id: number; name: string } | null; request: { id: number; start_date: string; end_date: string; part: string } | null;
};
export type LeaveHistory = {
  id: number; leave_type: { id: number; name: string; color: string | null } | null; period_start: string; period_end: string;
  entitled: number; used: number; transactions: LeaveLedgerRow[];
};

/** One period of a person's job (`GET /employees/{id}/history`), newest first. */
export type JobPeriod = {
  id: number; effective_from: string; effective_to: string | null; department: { id: number | null; name: string } | null; position: string | null;
  role: 'admin' | 'supervisor' | 'staff'; shift: { id: number | null; name: string } | null; status: 'active' | 'inactive'; reason: string | null;
  changed_by: { id: number; name: string } | null; recorded_at: string;
};
