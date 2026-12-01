<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Auth\TokenIssuer;
use App\Enums\Permission;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Tenant\SaveEmployeeRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\LeaveService;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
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
            ->when($request->string('status')->toString(), fn ($q, $s) => $q->where('status', $s), fn ($q) => $q->where('status', 'active'))
            ->orderBy('name')
            ->paginate(min(200, $request->integer('per_page', 50)));

        return UserResource::collection($users);
    }

    public function show(Request $request, User $employee): UserResource
    {
        $this->authorizeView($request->user(), $employee);

        return new UserResource($employee->load('department', 'locations:id,name'));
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
        $employee = User::query()->create(collect($data)->except('location_ids')->all() + [
            'role' => $role, 'password' => $data['password'] ?? $generated, 'must_change_password' => $generated !== null,
        ]);
        $employee->locations()->sync($data['location_ids'] ?? []);
        $leave->rollover();

        return response()->json(['data' => new UserResource($employee->load('department')), 'password' => $generated], 201);
    }

    public function update(SaveEmployeeRequest $request, User $employee, TokenIssuer $tokens): UserResource
    {
        $actor = $request->user();
        $data = $request->validated();
        $isManager = $actor->hasPermission(Permission::StaffManage);
        if (! $isManager && ! ($actor->hasPermission(Permission::CheckinControl) && $actor->manages($employee))) {
            throw new ApiException('FORBIDDEN', 'You cannot edit this person.', 403);
        }
        if (! $isManager) {
            // Supervisors: check-in rules, shift and contact details only.
            $data = collect($data)->only(['phone', 'position', 'shift_id', 'attendance_rules', 'location_ids'])->all();
        }
        if (isset($data['role']) && Role::from($data['role']) === Role::Admin && $employee->role !== Role::Admin) {
            $this->assertSeatAvailable(Role::Admin);
        }
        if ($employee->is($actor) && isset($data['role']) && $data['role'] !== Role::Admin->value) {
            throw new ApiException('FORBIDDEN', 'You cannot remove your own admin role.', 403);
        }

        $employee->update(collect($data)->except(['location_ids', 'password'])->all());
        if (array_key_exists('location_ids', $data)) {
            $employee->locations()->sync($data['location_ids']);
        }
        if (! empty($data['password'])) {
            $employee->forceFill(['password' => $data['password'], 'must_change_password' => true])->save();
            $tokens->revokeAllFor('tenant', $employee->id);
        }
        if (($data['status'] ?? null) === 'inactive') {
            $tokens->revokeAllFor('tenant', $employee->id);
        }

        return new UserResource($employee->load('department', 'locations:id,name'));
    }

    /**
     * Sets a new password (generated unless given) and signs the person out everywhere.
     */
    public function resetPassword(Request $request, User $employee, TokenIssuer $tokens): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor->hasPermission(Permission::StaffManage) || ($actor->hasPermission(Permission::StaffCreate) && $actor->manages($employee)), 403);
        $data = $request->validate(['password' => ['nullable', 'string', Password::min(8)]]);
        $generated = empty($data['password']) ? Str::password(10, symbols: false) : null;
        $employee->forceFill(['password' => $data['password'] ?? $generated, 'must_change_password' => true])->save();
        $tokens->revokeAllFor('tenant', $employee->id);

        return response()->json(['password' => $generated]);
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
