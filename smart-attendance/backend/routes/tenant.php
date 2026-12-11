<?php

use App\Http\Controllers\Api\V1\Tenant\AttendanceController;
use App\Http\Controllers\Api\V1\Tenant\AuditLogController;
use App\Http\Controllers\Api\V1\Tenant\CorrectionController;
use App\Http\Controllers\Api\V1\Tenant\DepartmentController;
use App\Http\Controllers\Api\V1\Tenant\EmployeeController;
use App\Http\Controllers\Api\V1\Tenant\HolidayController;
use App\Http\Controllers\Api\V1\Tenant\LeaveController;
use App\Http\Controllers\Api\V1\Tenant\LocationController;
use App\Http\Controllers\Api\V1\Tenant\NotificationController;
use App\Http\Controllers\Api\V1\Tenant\OvertimeController;
use App\Http\Controllers\Api\V1\Tenant\PunchController;
use App\Http\Controllers\Api\V1\Tenant\ReportController;
use App\Http\Controllers\Api\V1\Tenant\ScheduleOverrideController;
use App\Http\Controllers\Api\V1\Tenant\SettingController;
use App\Http\Controllers\Api\V1\Tenant\ShiftController;
use App\Http\Controllers\Api\V1\Tenant\TeamController;
use App\Http\Controllers\Api\V1\Tenant\TimetableController;
use App\Http\Controllers\Api\V1\Tenant\UploadController;
use Illuminate\Support\Facades\Route;

/*
| Company (tenant) routes. Loaded inside auth:api + tenant.user, so the
| company's database is already selected from the access token.
*/

// --- Everyone: own attendance, requests, calendar, notifications ---------
Route::get('attendance/today', [AttendanceController::class, 'today'])->name('attendance.today');
Route::post('attendance/punch', [AttendanceController::class, 'punch'])->name('attendance.punch');
Route::get('attendance/history', [AttendanceController::class, 'history'])->name('attendance.history');
Route::get('calendar', [AttendanceController::class, 'calendar'])->name('calendar');

// Direct uploads: a signed link to PUT one file straight to storage.
Route::post('uploads', [UploadController::class, 'store'])->middleware('throttle:30,1')->name('uploads.store');

Route::get('leave/types', [LeaveController::class, 'types'])->name('leave.types');
Route::get('leave/balances', [LeaveController::class, 'balances'])->name('leave.balances');
Route::get('leave/balances/{balance}/history', [LeaveController::class, 'balanceHistory'])->name('leave.balances.history');
Route::get('leave/approver', [LeaveController::class, 'approver'])->name('leave.approver');
Route::get('leave/substitutes', [LeaveController::class, 'substitutes'])->name('leave.substitutes');
Route::get('leave/requests', [LeaveController::class, 'index'])->name('leave.index');
Route::post('leave/requests', [LeaveController::class, 'store'])->name('leave.store');
Route::post('leave/requests/{leave}/cancel', [LeaveController::class, 'cancel'])->name('leave.cancel');
Route::post('leave/requests/{leave}/cover/accept', [LeaveController::class, 'acceptCover'])->name('leave.cover.accept');
Route::post('leave/requests/{leave}/cover/decline', [LeaveController::class, 'declineCover'])->name('leave.cover.decline');
Route::post('leave/requests/{leave}/substitute', [LeaveController::class, 'changeSubstitute'])->name('leave.substitute');
Route::get('leave/requests/{leave}/attachment', [LeaveController::class, 'attachment'])->name('leave.attachment');

Route::get('corrections/types', [CorrectionController::class, 'types'])->name('corrections.types');
Route::get('corrections', [CorrectionController::class, 'index'])->name('corrections.index');
Route::post('corrections', [CorrectionController::class, 'store'])->name('corrections.store');
Route::post('corrections/{correction}/cancel', [CorrectionController::class, 'cancel'])->name('corrections.cancel');
Route::get('corrections/{correction}/attachment', [CorrectionController::class, 'attachment'])->name('corrections.attachment');

Route::get('overtime', [OvertimeController::class, 'index'])->name('overtime.index');
Route::post('overtime', [OvertimeController::class, 'store'])->name('overtime.store');
Route::post('overtime/{overtime}/cancel', [OvertimeController::class, 'cancel'])->name('overtime.cancel');

Route::get('notifications', [NotificationController::class, 'index'])->name('notifications.index');
Route::post('notifications/read-all', [NotificationController::class, 'readAll'])->name('notifications.read-all');
Route::get('notifications/{id}', [NotificationController::class, 'show'])->name('notifications.show');
Route::post('notifications/{id}/read', [NotificationController::class, 'read'])->name('notifications.read');
Route::post('devices', [NotificationController::class, 'registerDevice'])->name('devices.register');
Route::delete('devices', [NotificationController::class, 'unregisterDevice'])->name('devices.unregister');
Route::get('devices/web-push', [NotificationController::class, 'webPush'])->name('devices.web-push');
Route::post('devices/web-push/report', [NotificationController::class, 'reportWebPush'])->middleware('throttle:10,1')->name('devices.web-push.report');

Route::get('reports/monthly', [ReportController::class, 'monthly'])->name('reports.monthly');
Route::get('reports/grid', [ReportController::class, 'grid'])->name('reports.grid');
Route::get('reports/daily', [ReportController::class, 'daily'])->name('reports.daily');
Route::get('reports/sheets', [ReportController::class, 'sheets'])->name('reports.sheets');
Route::get('reports/export', [ReportController::class, 'export'])->name('reports.export');

// Read-only reference data used by every screen.
Route::get('departments', [DepartmentController::class, 'index'])->name('departments.index');
Route::get('shifts', [ShiftController::class, 'index'])->name('shifts.index');
Route::get('timetables', [TimetableController::class, 'index'])->name('timetables.index');
Route::get('holidays', [HolidayController::class, 'index'])->name('holidays.index');

// --- Approvers (department heads, admins) --------------------------------
Route::middleware('permission:requests.approve')->group(function () {
    Route::post('leave/requests/{leave}/approve', [LeaveController::class, 'approve'])->name('leave.approve');
    Route::post('leave/requests/{leave}/reject', [LeaveController::class, 'reject'])->name('leave.reject');
    Route::post('corrections/{correction}/approve', [CorrectionController::class, 'approve'])->name('corrections.approve');
    Route::post('corrections/{correction}/reject', [CorrectionController::class, 'reject'])->name('corrections.reject');
    Route::post('overtime/{overtime}/approve', [OvertimeController::class, 'approve'])->name('overtime.approve');
    Route::post('overtime/{overtime}/reject', [OvertimeController::class, 'reject'])->name('overtime.reject');
    Route::get('team', [TeamController::class, 'index'])->name('team.index');
});

// --- Supervisors and admins: people, check-in control, roster ------------
Route::middleware('permission:staff.create,staff.manage,checkin.control,reports.department')->group(function () {
    Route::get('dashboard', [ReportController::class, 'dashboard'])->name('dashboard');
    Route::get('employees', [EmployeeController::class, 'index'])->name('employees.index');
    Route::get('employees/{employee}', [EmployeeController::class, 'show'])->name('employees.show');
    Route::get('employees/{employee}/sign-ins', [EmployeeController::class, 'signIns'])->name('employees.sign-ins');
    Route::get('employees/{employee}/invite', [TeamController::class, 'invite'])->name('employees.invite');
    Route::get('employees/{employee}/history', [EmployeeController::class, 'history'])->name('employees.history');
});
Route::middleware('permission:staff.create,staff.manage')->group(function () {
    Route::post('employees', [EmployeeController::class, 'store'])->name('employees.store');
    Route::post('employees/{employee}/reset-password', [EmployeeController::class, 'resetPassword'])->name('employees.reset-password');
    Route::match(['post', 'delete'], 'employees/{employee}/photo', [EmployeeController::class, 'photo'])->name('employees.photo');
});
Route::middleware('permission:staff.manage')->delete('employees/{employee}', [EmployeeController::class, 'destroy'])->name('employees.destroy');
Route::middleware('permission:staff.manage,checkin.control')->patch('employees/{employee}', [EmployeeController::class, 'update'])->name('employees.update');
Route::middleware('permission:checkin.control,corrections.edit')->group(function () {
    Route::get('punches', [PunchController::class, 'index'])->name('punches.index');
    Route::post('punches', [PunchController::class, 'store'])->name('punches.store');
    Route::patch('punches/{punch}', [PunchController::class, 'update'])->name('punches.update');
    Route::delete('punches/{punch}', [PunchController::class, 'destroy'])->name('punches.destroy');
    Route::get('punches/audits', [PunchController::class, 'audits'])->name('punches.audits');
    Route::get('roster', [ScheduleOverrideController::class, 'index'])->name('roster.index');
    Route::post('roster', [ScheduleOverrideController::class, 'store'])->name('roster.store');
    Route::delete('roster/{override}', [ScheduleOverrideController::class, 'destroy'])->name('roster.destroy');
});
Route::get('punches/{punch}/selfie', [PunchController::class, 'selfie'])->name('punches.selfie');

// --- Admins: company setup -------------------------------------------------
Route::middleware('permission:settings.manage')->group(function () {
    Route::get('settings', [SettingController::class, 'show'])->name('settings.show');
    Route::get('audit-log', [AuditLogController::class, 'index'])->name('audit-log');
    Route::put('settings', [SettingController::class, 'update'])->name('settings.update');
    Route::apiResource('departments', DepartmentController::class)->except(['index', 'show']);
    Route::apiResource('timetables', TimetableController::class)->except(['index', 'show']);
    Route::apiResource('shifts', ShiftController::class)->except(['index', 'show']);
    Route::post('holidays/import', [HolidayController::class, 'import'])->name('holidays.import');
    Route::apiResource('holidays', HolidayController::class)->except(['index', 'show']);
    Route::apiResource('locations', LocationController::class)->except('show');
    Route::post('locations/map-link', [LocationController::class, 'mapLink'])->name('locations.map-link');
    Route::get('locations/{location}/qr', [LocationController::class, 'qr'])->name('locations.qr');
    Route::post('notifications/broadcast', [NotificationController::class, 'broadcast'])->name('notifications.broadcast');
});
Route::middleware('permission:leave.manage')->group(function () {
    Route::post('leave/types', [LeaveController::class, 'storeType'])->name('leave.types.store');
    Route::patch('leave/types/{type}', [LeaveController::class, 'updateType'])->name('leave.types.update');
    Route::patch('leave/balances/{balance}', [LeaveController::class, 'adjustBalance'])->name('leave.balances.adjust');
    Route::post('corrections/types', [CorrectionController::class, 'storeType'])->name('corrections.types.store');
    Route::patch('corrections/types/{type}', [CorrectionController::class, 'updateType'])->name('corrections.types.update');
});
