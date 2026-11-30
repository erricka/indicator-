<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\RequestStatus;
use App\Http\Controllers\Controller;
use App\Models\AttendanceCorrection;
use App\Models\LeaveRequest;
use App\Models\OvertimeRequest;
use App\Models\User;
use App\Services\ReportService;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * "My Team": the people who report to me, how they are doing today, and the
 * requests waiting for my approval. Also the staff "connect app" invite.
 */
class TeamController extends Controller
{
    public function index(Request $request, ReportService $reports, TenantSettings $settings): JsonResponse
    {
        $actor = $request->user();
        $members = User::query()->active()->with('department:id,name,default_shift_id')
            ->whereIn('department_id', $actor->managedDepartmentIds())->whereKeyNot($actor->id)
            ->orderBy('name')->get();
        $today = CarbonImmutable::now($settings->timezone())->startOfDay();
        $days = $members->isEmpty() ? [] : $reports->days($members, $today, $today);
        $ids = $members->pluck('id');

        return response()->json([
            'data' => $members->map(fn (User $u) => [
                'id' => $u->id, 'name' => $u->name, 'employee_code' => $u->employee_code, 'position' => $u->position,
                'department' => $u->department?->name,
                'today' => collect($days[$u->id][$today->toDateString()] ?? [])->only(['status', 'punches', 'worked_minutes', 'leave', 'holiday']),
            ])->values(),
            'pending' => [
                'leave' => LeaveRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)->count(),
                'corrections' => AttendanceCorrection::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)->count(),
                'overtime' => OvertimeRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)->count(),
            ],
        ]);
    }

    /**
     * Text for the "connect app" QR code: scanning it fills in the company
     * code and employee ID on the sign-in screen (no password inside).
     */
    public function invite(Request $request, User $employee, TenantManager $tenancy): JsonResponse
    {
        abort_unless($request->user()->manages($employee), 403);
        $company = $tenancy->tenant()->code;

        return response()->json([
            'payload' => "khatt-invite:{$company}:{$employee->employee_code}",
            'company' => $company,
            'employee_code' => $employee->employee_code,
        ]);
    }
}
