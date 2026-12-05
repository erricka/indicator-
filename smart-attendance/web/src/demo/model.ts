import type { JobRow } from './jobs';
import type { ChangeEntry } from './changes';
export type Role = 'admin' | 'supervisor' | 'staff';

export const PERMISSIONS: Record<Role, string[]> = {
  admin: ['attendance.self', 'reports.self', 'reports.department', 'reports.all', 'checkin.control', 'staff.create', 'staff.manage', 'requests.approve', 'corrections.edit', 'settings.manage', 'leave.manage'],
  supervisor: ['reports.department', 'checkin.control', 'staff.create', 'requests.approve', 'attendance.self', 'reports.self'],
  staff: ['attendance.self', 'reports.self'],
};

export type User = {
  /** Demo only: the profile photo as a small JPEG data URL. */
  photo?: string | null;
  id: number; employee_code: string; name: string; email: string | null; phone: string | null; password: string; role: Role;
  department_id: number | null; position: string | null; shift_id: number | null; hire_date: string | null; status: 'active' | 'inactive';
  language: 'en' | 'km'; attendance_rules: Record<string, unknown>; location_ids: number[]; must_change_password: boolean; last_login_at: string | null;
};
export type Department = { id: number; name: string; code: string | null; kind: string | null; parent_id: number | null; head_user_id: number | null; default_shift_id: number | null; location_ids: number[] };
export type Timetable = { id: number; name: string; start_time: string; end_time: string; break_minutes?: number; checkin_opens_before: number; late_grace_minutes: number; checkout_closes_after: number; require_checkout: boolean };
export type Shift = { id: number; name: string; color: string | null; is_default: boolean; timetable_ids: number[]; weekdays?: Record<string, number[]> | null };
export type Holiday = { id: number; date: string; name: string; local_name: string | null; type: string; source: string; active?: boolean };
export type Site = {
  id: number; name: string; code: string | null; address: string | null; kind: 'circle' | 'polygon'; latitude: number | null; longitude: number | null;
  radius_meters: number; polygon: null; ip_ranges: string[]; active: boolean; qr: string;
};
export type Punch = {
  id: number; user_id: number; work_date: string; timetable_id: number | null; type: 'in' | 'out'; at: string; status: string; offset_minutes: number;
  mode: 'office' | 'remote' | 'field'; source: string; verified_by: string | null; latitude: number | null; longitude: number | null; accuracy: number | null;
  ip: string | null; location_id: number | null; distance_meters: number | null; has_selfie: boolean; note: string | null;
};
export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
type Decision = { status: Status; approver_id: number | null; decided_by: number | null; decided_at: string | null; response_note: string | null; created_at: string };
export type Leave = Decision & { id: number; user_id: number; leave_type_id: number; start_date: string; end_date: string; part: 'full' | 'am' | 'pm' | 'time'; start_time: string | null; end_time: string | null; days: number; reason: string; has_attachment: boolean };
export type Correction = Decision & { id: number; user_id: number; work_date: string; timetable_id: number | null; punch_type: 'in' | 'out'; requested_time: string; correction_type_id: number | null; reason: string; has_attachment: boolean; punch_id: number | null };
export type Overtime = Decision & { id: number; user_id: number; work_date: string; start_time: string; end_time: string; minutes: number; reason: string };
export type LeaveType = { id: number; name: string; code: string; days_per_year: number; is_paid: boolean; requires_attachment: boolean; min_service_months?: number; color: string; active: boolean; position: number };
export type CorrectionType = { id: number; name: string; code: string; requires_attachment: boolean; active: boolean };
export type Override = { id: number; user_id: number | null; department_id: number | null; start_date: string; end_date: string; kind: 'day_off' | 'work_day' | 'shift'; shift_id: number | null; note: string | null; created_by: number | null };
export type Notice = { id: string; user_id: number; kind: string; data: { title: string; body: string; screen?: string; from?: string }; read: boolean; created_at: string };
export type Audit = { id: number; employee_id: number; actor_id: number | null; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; created_at: string };
export type Settings = {
  weekend_days: number[]; checkin_verification: string; max_gps_accuracy_meters: number; leave_reset_basis: string; require_selfie: boolean;
  allowed_modes: string[]; telegram_bot_token: string | null; telegram_chat_id: string | null; telegram_events: string[]; holidays_auto_import?: boolean;
};

export type Company = {
  users: User[]; departments: Department[]; timetables: Timetable[]; shifts: Shift[]; holidays: Holiday[]; sites: Site[];
  punches: Punch[]; leaves: Leave[]; corrections: Correction[]; overtime: Overtime[]; leaveTypes: LeaveType[]; correctionTypes: CorrectionType[];
  roster: Override[]; notices: Notice[]; audits: Audit[]; settings: Settings; entitlements: Record<string, number>; seq: number;
  /** Audit log of admin changes (see changes.ts); missing in demo data saved before it existed. */
  changes?: ChangeEntry[];
  /** Job history (see jobs.ts); built on first read. */
  jobs?: JobRow[];
};

export type Tenant = {
  id: string; name: string; code: string; status: 'active' | 'suspended'; timezone: string; country_code: string; contact_name: string | null;
  contact_email: string | null; plan: string | null; max_employees: number | null; max_admins: number; expires_at: string | null; created_at: string;
};

export type State = { version: number; generatedFor: string; owner: { id: number; name: string; email: string; password: string }; tenants: Tenant[]; companies: Record<string, Company>; platformLog?: ChangeEntry[] };
