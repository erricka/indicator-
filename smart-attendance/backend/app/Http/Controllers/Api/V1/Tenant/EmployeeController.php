<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Auth\TokenIssuer;
use App\Enums\Permission;
use App\Enums\RequestStatus;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Tenant\SaveEmployeeRequest;
use App\Http\Resources\UserResource;
use App\Models\AttendanceCorrection;
use App\Models\EmploymentRecord;
use App\Models\LeaveRequest;
use App\Models\OvertimeRequest;
use App\Models\SignIn;
use App\Models\User;
use App\Services\ApprovalWorkflow;
use App\Services\AuditTrail;
use App\Services\EmploymentHistory;
use App\Services\LeaveService;
use App\Services\PhoneCheck;
use App\Services\ProfilePhoto;
use App\Services\SignInInvites;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

/**
 * Staff accounts. Admins manage everyone; supervisors add and look after staff
 * in the departments they head.
 */
class EmployeeController extends Controller
{
    public function __construct(private TenantManager $tenancy) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        $users = User::query()->visibleTo($request->user())
            ->with('department:id,name')
            ->when($request->string('search')->toString(), fn ($q, $s) => $q->where(fn ($w) => $w->where('name', 'ilike', "%{$s}%")->orWhere('employee_code', 'ilike', "%{$s}%")->orWhere('email', 'ilike', "%{$s}%")))
            ->when($request->integer('department_id'), fn ($q, $d) => $q->where('department_id', $d))
            ->when($request->string('role')->toString(), fn ($q, $r) => $q->where('role', $r))
            ->when($request->string('status')->toString(), fn ($q, $s) => $q->whereIn('status', explode(',', $s)), fn ($q) => $q->where('status', 'active'))
            ->orderBy('name')
            ->paginate(min(200, $request->integer('per_page', 50)));

        return UserResource::collection($users);
    }

    public function show(Request $request, User $employee): UserResource
    {
        $this->authorizeView($request->user(), $employee);

        return new UserResource($employee->load('department', 'locations:id,name'));
    }

    /**
     * The person's latest sign-ins: when, from which IP address, phone or computer.
     * Visible to the same people who see their contact details.
     */
    public function signIns(Request $request, User $employee): JsonResponse
    {
        $this->authorizeView($request->user(), $employee);
        $rows = SignIn::query()->where('user_id', $employee->id)->latest('created_at')->latest('id')->limit(10)->get();

        return response()->json(['data' => $rows->map(fn (SignIn $s) => [
            'at' => $s->created_at?->toIso8601String(),
            'device' => $s->device,
            'app' => $s->client === 'app',
            'ip' => $s->ip,
        ])->values()]);
    }

    public function store(SaveEmployeeRequest $request, LeaveService $leave): JsonResponse
    {
        $actor = $request->user();
        $data = $request->validated();
        $role = Role::from($data['role'] ?? Role::Staff->value);
        if (! $actor->hasPermission(Permission::StaffManage)) {
            // Supervisors may only add staff into the departments they head.
            if ($role !== Role::Staff || ! in_array((int) ($data['department_id'] ?? 0), $actor->managedDepartmentIds(), true)) {
                throw new ApiException('FORBIDDEN', 'You can add staff to your own department only.', 403);
            }
        }
        $this->assertSeatAvailable($role);

        $generated = empty($data['password']) ? Str::password(10, symbols: false) : null;
        // The form sends an empty password to mean "generate one", so it must not be copied as is.
        $employee = User::query()->create(collect($data)->except(['location_ids', 'password', 'role'])->all() + [
            'role' => $role, 'password' => $data['password'] ?? $generated, 'must_change_password' => $generated !== null,
        ]);
        $this->syncSites($employee, $data['location_ids'] ?? []);
        $leave->rollover();
        // Staff sign in with their QR code; the password they get is never used, so it is not shown.
        $shown = $employee->signsInWithQrOnly() ? null : $generated;

        return response()->json(['data' => new UserResource($employee->load('department')), 'password' => $shown], 201);
    }

    public function update(SaveEmployeeRequest $request, User $employee, TokenIssuer $tokens, EmploymentHistory $history, TenantSettings $settings): UserResource
    {
        $actor = $request->user();
        $data = $request->validated();
        $isManager = $actor->hasPermission(Permission::StaffManage);
        if (! $isManager && ! ($actor->hasPermission(Permission::CheckinControl) && $actor->manages($employee))) {
            throw new ApiException('FORBIDDEN', 'You cannot edit this person.', 403);
        }
        if (! $isManager) {
            // Supervisors: check-in rules, shift and contact details only.
            $data = collect($data)->only(['phone', 'position', 'shift_id', 'attendance_rules', 'location_ids', 'effective_from', 'change_reason'])->all();
        }
        if (isset($data['role']) && Role::from($data['role']) === Role::Admin && $employee->role !== Role::Admin) {
            $this->assertSeatAvailable(Role::Admin);
        }
        if ($employee->is($actor) && isset($data['role']) && $data['role'] !== Role::Admin->value) {
            throw new ApiException('FORBIDDEN', 'You cannot remove your own admin role.', 403);
        }

        $from = $data['effective_from'] ?? null;
        if ($from !== null) {
            if ($from > CarbonImmutable::now($settings->timezone())->toDateString()) {
                throw new ApiException('EFFECTIVE_DATE_IN_FUTURE', 'A change can take effect today at the latest.');
            }
            $start = $history->currentStart($employee);
            if ($start !== null && $from < $start) {
                throw new ApiException('EFFECTIVE_DATE_TOO_EARLY', 'A change cannot take effect before :date, when the current job period began.', 422, ['date' => $start]);
            }
        }
        $oldPhone = $employee->phone;
        $wasQrOnly = $employee->signsInWithQrOnly();
        $history->using($from, $data['change_reason'] ?? null, fn () => $employee->update(collect($data)->except(['location_ids', 'password', 'effective_from', 'change_reason'])->all()));
        if (array_key_exists('location_ids', $data)) {
            $this->syncSites($employee, $data['location_ids']);
        }
        if ($employee->phone !== $oldPhone) {
            // A new number must be confirmed again: their phones sign in afresh.
            app(PhoneCheck::class)->forget($employee);
            $tokens->revokeAllFor('tenant', $employee->id);
        }
        if (! empty($data['password'])) {
            $employee->forceFill(['password' => $data['password'], 'must_change_password' => true])->save();
            $tokens->revokeAllFor('tenant', $employee->id);
            app(AuditTrail::class)->record('employee.password_reset', $employee);
        }
        // Promoted from staff: they now sign in with a password nobody knows, so make one and show it once.
        $generated = null;
        if ($wasQrOnly && ! $employee->signsInWithQrOnly() && empty($data['password'])) {
            $generated = Str::password(10, symbols: false);
            $employee->forceFill(['password' => $generated, 'must_change_password' => true])->save();
            app(AuditTrail::class)->record('employee.password_reset', $employee);
        }
        if (($data['status'] ?? null) === 'inactive') {
            $tokens->revokeAllFor('tenant', $employee->id);
        }

        return (new UserResource($employee->load('department', 'locations:id,name')))->additional(['password' => $generated]);
    }

    /**
     * Someone left the company: they can no longer sign in, their open requests
     * are withdrawn, they leave the staff list and stop counting towards the
     * plan. Their attendance stays in past reports and the job history.
     */
    public function destroy(Request $request, User $employee, TokenIssuer $tokens, EmploymentHistory $history, TenantSettings $settings, ApprovalWorkflow $approvals): JsonResponse
    {
        $actor = $request->user();
        $data = $request->validate([
            'left_on' => ['nullable', 'date_format:Y-m-d'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);
        if ($employee->is($actor)) {
            throw new ApiException('FORBIDDEN', 'You cannot remove your own account.', 403);
        }
        if ($employee->role === Role::Admin && User::query()->active()->where('role', Role::Admin)->whereKeyNot($employee->id)->doesntExist()) {
            throw new ApiException('LAST_ADMIN', 'The company needs at least one admin.', 422);
        }
        if ($employee->status === 'inactive') {
            return response()->json(['data' => new UserResource($employee->load('department'))]);
        }

        $today = CarbonImmutable::now($settings->timezone())->toDateString();
        $from = min($data['left_on'] ?? $today, $today);
        $start = $history->currentStart($employee);
        if ($start !== null && $from < $start) {
            $from = $start;
        }

        DB::connection('tenant')->transaction(function () use ($employee, $actor, $history, $from, $data, $approvals) {
            foreach ([LeaveRequest::class, AttendanceCorrection::class, OvertimeRequest::class] as $model) {
                $model::query()->where('user_id', $employee->id)->where('status', RequestStatus::Pending)->get()
                    ->each(function (Model $open) use ($actor, $approvals) {
                        $open->forceFill(['status' => RequestStatus::Cancelled, 'decided_by' => $actor->id, 'decided_at' => now(), 'response_note' => __('Left the company')])->save();
                        $approvals->clearWaitingAlerts(ApprovalWorkflow::kindOf($open), $open);
                    });
            }
            $history->using($from, $data['reason'] ?? 'Left the company', fn () => $employee->update(['status' => 'inactive']));
        });
        $tokens->revokeAllFor('tenant', $employee->id);
        $employee->deviceTokens()->delete();
        app(PhoneCheck::class)->forget($employee);
        app(SignInInvites::class)->forget($employee);
        app(AuditTrail::class)->record('employee.left', $employee, null, ['left_on' => $from, 'reason' => $data['reason'] ?? null]);

        return response()->json(['data' => new UserResource($employee->load('department'))]);
    }

    /**
     * Sets a new password (generated unless given) and signs the person out everywhere.
     */
    public function resetPassword(Request $request, User $employee, TokenIssuer $tokens): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor->hasPermission(Permission::StaffManage) || ($actor->hasPermission(Permission::StaffCreate) && $actor->manages($employee)), 403);
        if ($employee->signsInWithQrOnly()) {
            throw new ApiException('QR_SIGN_IN_ONLY', 'Staff have no password: show them their sign-in QR code instead.', 422);
        }
        $data = $request->validate(['password' => ['nullable', 'string', Password::min(8)]]);
        $generated = empty($data['password']) ? Str::password(10, symbols: false) : null;
        $employee->forceFill(['password' => $data['password'] ?? $generated, 'must_change_password' => true])->save();
        $tokens->revokeAllFor('tenant', $employee->id);
        app(AuditTrail::class)->record('employee.password_reset', $employee);

        return response()->json(['password' => $generated]);
    }

    /**
     * HR sets or removes someone's profile photo (same people they may reset passwords for).
     */
    public function photo(Request $request, User $employee, ProfilePhoto $photos): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor->hasPermission(Permission::StaffManage) || ($actor->hasPermission(Permission::StaffCreate) && $actor->manages($employee)), 403);
        if ($request->isMethod('delete')) {
            $photos->remove($employee);
        } else {
            $request->validate(['photo' => ['required_without:photo_key', 'file', 'mimes:jpg,jpeg,png,webp', 'max:8192'], 'photo_key' => ['nullable', 'string', 'max:255']]);
            $photos->set($employee, $request->file('photo') ?? $request->string('photo_key')->toString(), $actor);
        }

        return response()->json(['data' => new UserResource($employee->fresh()->load('department', 'locations:id,name'))]);
    }

    /**
     * Job history, newest first: unit, position, role, shift and status per period.
     */
    public function history(Request $request, User $employee): JsonResponse
    {
        $this->authorizeView($request->user(), $employee);
        $rows = EmploymentRecord::query()->with('changedBy:id,name')->where('user_id', $employee->id)
            ->orderByDesc('effective_from')->orderByDesc('id')->get()
            ->map(fn (EmploymentRecord $r) => [
                'id' => $r->id,
                'effective_from' => $r->effective_from->toDateString(),
                'effective_to' => $r->effective_to?->toDateString(),
                'department' => $r->department_name !== null ? ['id' => $r->department_id, 'name' => $r->department_name] : null,
                'position' => $r->position,
                'role' => $r->role,
                'shift' => $r->shift_name !== null ? ['id' => $r->shift_id, 'name' => $r->shift_name] : null,
                'status' => $r->status,
                'reason' => $r->reason,
                'changed_by' => $r->changedBy ? ['id' => $r->changedBy->id, 'name' => $r->changedBy->name] : null,
                'recorded_at' => $r->created_at?->toIso8601String(),
            ]);

        return response()->json(['data' => $rows->values()]);
    }

    /**
     * Sets the person's own sites and logs the change.
     *
     * @param  array<int, mixed>  $ids
     */
    private function syncSites(User $employee, array $ids): void
    {
        $before = $employee->locations()->pluck('locations.id')->sort()->values()->all();
        $employee->locations()->sync($ids);
        $after = $employee->locations()->pluck('locations.id')->sort()->values()->all();
        if ($before !== $after) {
            app(AuditTrail::class)->record('employee.sites_changed', $employee, ['location_ids' => $before], ['location_ids' => $after]);
        }
    }

    private function authorizeView(User $actor, User $employee): void
    {
        abort_unless($actor->is($employee) || $actor->manages($employee), 403);
    }

    /**
     * Plan limits set by the platform: total staff and admin seats.
     */
    private function assertSeatAvailable(Role $role): void
    {
        $tenant = $this->tenancy->tenant();
        if ($tenant->max_employees !== null && User::query()->active()->count() >= $tenant->max_employees) {
            throw new ApiException('EMPLOYEE_LIMIT', 'Your plan allows :count employees. Contact your provider to add more.', 422, ['count' => $tenant->max_employees]);
        }
        if ($role === Role::Admin && User::query()->active()->where('role', Role::Admin)->count() >= $tenant->max_admins) {
            throw new ApiException('ADMIN_LIMIT', 'Your plan includes :count admin accounts.', 422, ['count' => $tenant->max_admins]);
        }
    }
}
