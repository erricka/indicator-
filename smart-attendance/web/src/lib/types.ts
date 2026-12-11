export type Role = 'admin' | 'supervisor' | 'staff';
export type Permission =
  | 'attendance.self' | 'reports.self' | 'reports.department' | 'reports.all' | 'checkin.control'
  | 'staff.create' | 'staff.manage' | 'requests.approve' | 'corrections.edit' | 'settings.manage' | 'leave.manage';

export type Tenant = {
  id: string; name: string; code: string; status: 'active' | 'suspended' | 'provisioning'; timezone: string; country_code: string;
  contact_name: string | null; contact_email: string | null; plan: string | null; max_employees: number | null; max_admins: number;
  expires_at: string | null; expired: boolean; created_at: string;
};

export type Employee = {
  id: number; employee_code: string; name: string; email: string | null; phone: string | null; role: Role; permissions: Permission[];
  department?: { id: number; name: string } | null; department_id: number | null; position: string | null; shift_id: number | null;
  hire_date: string | null; status: 'active' | 'inactive'; language: 'en' | 'km';
  attendance_rules: { allowed_modes?: string[] | null; location_exempt?: boolean; require_selfie?: boolean | null };
  avatar_url: string | null; must_change_password: boolean; last_login_at: string | null; location_ids?: number[];
};

/** What an owner portal user may do (owners: everything; users.manage is owners only). */
export type PlatformPermission =
  | 'tenants.view' | 'tenants.create' | 'tenants.update' | 'tenants.admin_passwords' | 'tenants.reset_data'
  | 'audit.view' | 'monitoring.view' | 'users.manage';

export type PlatformUser = {
  id: number; name: string; email: string; role: 'owner' | 'sub_admin'; status: 'active' | 'inactive';
  permissions: PlatformPermission[]; all_tenants: boolean; tenants: { id: string; code: string; name: string }[];
  last_login_at: string | null; created_at: string | null;
};

export type Me =
  | { type: 'super_admin'; user: { id: number; name: string; email: string; role: 'super_admin'; platform_role: 'owner' | 'sub_admin'; permissions: PlatformPermission[]; all_tenants: boolean } }
  | { type: 'tenant'; user: Employee; tenant: Tenant };

export type Department = {
  id: number; name: string; code: string | null; kind: string | null; parent_id: number | null;
  head: { id: number; name: string; employee_code: string } | null; default_shift_id: number | null; members_count: number; location_ids: number[];
};

export type Timetable = {
  id: number; name: string; start_time: string; end_time: string; break_minutes: number; checkin_opens_before: number; late_grace_minutes: number;
  checkout_closes_after: number; require_checkout: boolean;
};
/** Sessions per weekday (0 = Sunday … 6 = Saturday); a day left out is a rest day. */
export type WeekPattern = Record<string, number[]>;
export type ShiftVersion = { effective_from: string | null; timetable_ids: number[]; weekdays: WeekPattern | null; reason: string | null; upcoming: boolean };
export type Shift = { id: number; name: string; color: string | null; is_default: boolean; timetables: Timetable[]; weekdays: WeekPattern | null; versions?: ShiftVersion[] };
export type Holiday = { id: number; date: string; name: string; local_name: string | null; type: string; source: string; active: boolean };
export type Location = {
  id: number; name: string; code: string | null; address: string | null; kind: 'circle' | 'polygon'; latitude: number | null; longitude: number | null;
  radius_meters: number; ip_ranges: string[]; active: boolean;
};

export type Punch = { type: 'in' | 'out'; time: string; status: string; timetable_id: number | null; site: string | null; source: string };
export type DayStatus =
  | 'present' | 'late' | 'early' | 'incomplete' | 'in_progress' | 'absent' | 'not_yet' | 'leave' | 'holiday' | 'weekend' | 'day_off' | 'rest_day_work' | 'upcoming' | 'not_started';
export type Day = {
  date: string; status: DayStatus; scheduled: boolean; holiday: string | null; shift: string | null;
  leave: { code: string; name: string; color: string | null; part: string; days_on_date: number } | null;
  punches: Punch[]; worked_minutes: number; overtime_minutes: number; late_count: number; late_minutes: number; early_count: number; early_minutes: number; missing_punches: number;
};
export type PersonRef = { id: number; employee_code: string; name: string; position: string | null; department?: string | null };
export type GridRow = { user: PersonRef; days: Day[] };

export type MonthlyRow = {
  user: PersonRef; scheduled_days: number; working_days_to_date: number; present_days: number; late_count: number; late_minutes: number;
  early_count: number; early_minutes: number; absent_days: number; missing_punches: number; leave_days: number; leave_by_type: Record<string, number>;
  holidays: number; worked_minutes: number; overtime_minutes: number; attendance_rate: number | null;
};

export type DashboardPerson = { user: PersonRef; status: DayStatus; punches: Punch[]; holiday: string | null; leave: Day['leave']; worked_minutes: number };
export type Dashboard = {
  date: string;
  totals: { active_employees: number; attended: number; late: number; on_leave: number; absent: number; not_yet: number; holiday: number; day_off: number };
  attendance: DashboardPerson[]; away: DashboardPerson[];
};

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
type RequestPeople = {
  user: { id: number; name: string; employee_code: string; position: string | null } | null; approver: { id: number; name: string } | null;
  decided_by: { id: number; name: string } | null; status: RequestStatus; decided_at: string | null; response_note: string | null; created_at: string;
};
export type LeaveRequest = RequestPeople & {
  id: number; type: { id: number; name: string; code: string; color: string | null }; start_date: string; end_date: string;
  part: 'full' | 'am' | 'pm' | 'time'; start_time: string | null; end_time: string | null; days: number; reason: string; has_attachment: boolean;
  waiting_for?: 'substitute' | 'head' | 'hr' | null;
  // The colleague covering while the person is away: they accept before the request goes on.
  substitute?: { id: number; name: string | null; status: 'pending' | 'accepted' | 'declined' | null; note: string | null; at: string | null } | null;
};
export type Colleague = { id: number; name: string; employee_code: string; position: string | null; department: string | null; same_unit: boolean };
export type Correction = RequestPeople & {
  id: number; work_date: string; session: string | null; timetable_id: number | null; punch_type: 'in' | 'out'; requested_time: string;
  type: { id: number; name: string; code: string } | null; reason: string; has_attachment: boolean; punch_id: number | null;
};
export type Overtime = RequestPeople & { id: number; work_date: string; start_time: string; end_time: string; minutes: number; reason: string };
export type Paged<T> = { data: T[]; meta: { total: number; current_page: number; last_page: number } };

export type LeaveType = {
  id: number; name: string; code: string; color: string | null; days_per_year: number; is_paid: boolean; requires_attachment: boolean; min_service_months?: number;
  active: boolean; position: number;
};
export type CorrectionType = { id: number; name: string; code: string; requires_attachment: boolean; active: boolean };
export type Balance = {
  balance_id: number; leave_type_id: number; name: string; code: string; color: string | null; is_paid: boolean; requires_attachment: boolean;
  period_start: string; period_end: string; entitled: number; used: number; pending: number; remaining: number;
};

export type AdminPunch = {
  id: number; user: { id: number; name: string; employee_code: string } | null; work_date: string; session: string | null; timetable_id: number | null;
  type: 'in' | 'out'; time: string; at: string; status: string; offset_minutes: number; mode: string; source: string; verified_by: string | null;
  site: { id: number; name: string; code: string | null } | null; distance_meters: number | null; latitude: number | null; longitude: number | null;
  accuracy: number | null; ip: string | null; has_selfie: boolean; note: string | null;
};
export type Notice = { id: string; kind: string; data: { title: string; body: string; screen?: string; [k: string]: unknown }; read: boolean; created_at: string };

/** One row of a leave balance's ledger (`GET /leave/balances/{id}/history`). */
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
