<?php

namespace App\Enums;

enum Permission: string
{
    /** Clock in/out, request leave, missed attendance and overtime for yourself. */
    case AttendanceSelf = 'attendance.self';
    /** See your own report. */
    case ReportsViewSelf = 'reports.self';
    /** Read-only reports for your department (supervisor). */
    case ReportsViewDepartment = 'reports.department';
    /** Reports for the whole company (admin). */
    case ReportsViewAll = 'reports.all';
    /** Edit punches and check-in rules for staff in scope. */
    case CheckinControl = 'checkin.control';
    /** Add staff (supervisors: into their own department). */
    case StaffCreate = 'staff.create';
    /** Edit any staff record, roles and passwords. */
    case StaffManage = 'staff.manage';
    /** Approve or reject leave, missed attendance and overtime in scope. */
    case RequestsApprove = 'requests.approve';
    /** Edit missed-attendance records directly. */
    case CorrectionsEdit = 'corrections.edit';
    /** Company structure, shifts, timetables, holidays, weekends, locations. */
    case SettingsManage = 'settings.manage';
    /** Leave types and balances. */
    case LeaveManage = 'leave.manage';
}
