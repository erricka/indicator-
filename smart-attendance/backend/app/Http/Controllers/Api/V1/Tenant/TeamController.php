<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\RequestStatus;
use App\Http\Controllers\Controller;
use App\Models\AttendanceCorrection;
use App\Models\LeaveRequest;
use App\Models\OvertimeRequest;
use App\Models\User;
use App\Services\ReportService;
use App\Services\SignInInvites;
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
                // Leave waiting for HR is not a head's to decide.
                'leave' => LeaveRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)
                    ->where(fn ($w) => $w->whereNull('stage')->orWhere('stage', '!=', 'substitute'))
                    ->when(! $actor->isAdmin(), fn ($q) => $q->where(fn ($w) => $w->whereNull('stage')->orWhere('stage', '!=', 'hr')))->count(),
                'corrections' => AttendanceCorrection::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)->count(),
                'overtime' => OvertimeRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Pending)->count(),
            ],
        ]);
    }

    /**
     * Text for the "connect app" QR code: scanning it fills in the company
     * code and employee ID on the sign-in screen (no password inside).
     */
    public function invite(Request $request, User $employee, TenantManager $tenancy, SignInInvites $invites): JsonResponse
    {
        abort_unless($request->user()->manages($employee), 403);
        $company = $tenancy->tenant()->code;
        ['token' => $token, 'expires_at' => $expires] = $invites->for($employee);

        $payload = "khatt-invite:{$company}:{$employee->employee_code}:{$token}";

        return response()->json([
            // Scanned in the phone app, this signs the person in: nothing to type.
            'payload' => $payload,
            // The same as a web address, for the QR code: a phone's own camera opens it in the
            // phone app's browser version (/app), which signs the person in.
            'link' => url('/app/').'/?invite='.rawurlencode($payload),
            'company' => $company,
            'employee_code' => $employee->employee_code,
            'expires_at' => $expires->toIso8601String(),
        ]);
    }
}
