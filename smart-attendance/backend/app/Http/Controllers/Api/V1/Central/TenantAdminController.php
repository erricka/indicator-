<?php

namespace App\Http\Controllers\Api\V1\Central;

use App\Auth\TokenIssuer;
use App\Enums\RequestStatus;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\AttendanceCorrection;
use App\Models\Department;
use App\Models\LeaveRequest;
use App\Models\OvertimeRequest;
use App\Models\Tenant;
use App\Models\User;
use App\Services\AuditTrail;
use App\Services\EmploymentHistory;
use App\Services\PhoneCheck;
use App\Services\SignInInvites;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Owner portal: a company's admin accounts. The platform adds an admin (a new
 * account, or someone already in the company), changes an admin back to supervisor
 * or staff, or removes them. Admin seats on the plan and "at least one admin" hold.
 */
class TenantAdminController extends Controller
{
    public function __construct(private TenantManager $tenancy) {}

    /**
     * Active people who are not admins yet, to pick one to make admin.
     */
    public function people(Request $request, Tenant $tenant): JsonResponse
    {
        $this->enter($request, $tenant);
        $search = $request->string('search')->toString();
        $people = User::query()->active()->where('role', '!=', Role::Admin)->with('department:id,name')
            ->when($search, fn ($q, $s) => $q->where(fn ($w) => $w->where('name', 'ilike', "%{$s}%")->orWhere('employee_code', 'ilike', "%{$s}%")))
            ->orderBy('name')->limit(200)->get();

        return response()->json(['data' => $people->map(fn (User $u) => [
            'id' => $u->id, 'employee_code' => $u->employee_code, 'name' => $u->name, 'role' => $u->role->value,
            'position' => $u->position, 'department' => $u->department?->name,
        ])->values()]);
    }

    /**
     * Makes someone in the company an admin (`user_id`), or adds a new admin account.
     * Returns a password once when one was generated: always for a new account, and for
     * staff, who sign in by QR code and so had no password of their own.
     */
    public function store(Request $request, Tenant $tenant, EmploymentHistory $history): JsonResponse
    {
        $this->enter($request, $tenant);
        $data = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'name' => ['required_without:user_id', 'nullable', 'string', 'max:150'],
            'employee_code' => ['required_without:user_id', 'nullable', 'string', 'max:40', Rule::unique('tenant.users', 'employee_code')],
            'email' => ['nullable', 'email', 'max:255', Rule::unique('tenant.users', 'email')],
            'password' => ['nullable', 'string', Password::min(8)],
        ]);
        if (User::query()->active()->where('role', Role::Admin)->count() >= $tenant->max_admins) {
            throw new ApiException('ADMIN_LIMIT', 'All :count admin seats are in use. Raise "Admin seats" first.', 422, ['count' => $tenant->max_admins]);
        }

        $generated = null;
        if (! empty($data['user_id'])) {
            $user = User::query()->active()->whereKey($data['user_id'])->where('role', '!=', Role::Admin)->firstOrFail();
            $wasStaff = $user->signsInWithQrOnly();
            $history->using(null, 'Made admin by the platform', fn () => $user->update(['role' => Role::Admin]));
            if ($wasStaff || ! empty($data['password'])) {
                $generated = empty($data['password']) ? Str::password(12, symbols: false) : null;
                $user->forceFill(['password' => $data['password'] ?? $generated, 'must_change_password' => true])->save();
            }
            // They stay signed in: their apps reload their permissions and show the admin screens.
            $action = 'company.admin_promoted';
        } else {
            $generated = empty($data['password']) ? Str::password(12, symbols: false) : null;
            $head = Department::query()->whereNull('parent_id')->orderBy('id')->value('id');
            $user = User::query()->create([
                'name' => $data['name'], 'employee_code' => $data['employee_code'], 'email' => $data['email'] ?? null,
                'role' => Role::Admin, 'department_id' => $head, 'password' => $data['password'] ?? $generated, 'must_change_password' => true,
            ]);
            $action = 'company.admin_added';
        }
        app(AuditTrail::class)->record($action, $tenant, null, ['employee_code' => $user->employee_code, 'name' => $user->name]);

        return response()->json(['admin' => $this->row($user), 'password' => $generated], 201);
    }

    /**
     * An admin is no longer one: back to supervisor or staff (`role`), or removed from
     * the company (`role` "remove": they can no longer sign in; their history is kept).
     */
    public function update(Request $request, Tenant $tenant, string $admin, EmploymentHistory $history, TokenIssuer $tokens): JsonResponse
    {
        $this->enter($request, $tenant);
        $data = $request->validate(['role' => ['required', Rule::in([Role::Supervisor->value, Role::Staff->value, 'remove'])]]);
        // Looked up here, once the company's own database is selected.
        $admin = User::query()->active()->where('role', Role::Admin)->findOrFail((int) $admin);
        if (User::query()->active()->where('role', Role::Admin)->whereKeyNot($admin->id)->doesntExist()) {
            throw new ApiException('LAST_ADMIN', 'The company needs at least one admin. Add another admin first.', 422);
        }

        if ($data['role'] === 'remove') {
            DB::connection('tenant')->transaction(function () use ($admin, $history) {
                foreach ([LeaveRequest::class, AttendanceCorrection::class, OvertimeRequest::class] as $model) {
                    $model::query()->where('user_id', $admin->id)->where('status', RequestStatus::Pending)
                        ->update(['status' => RequestStatus::Cancelled, 'decided_at' => now(), 'response_note' => __('Left the company')]);
                }
                $history->using(null, 'Removed by the platform', fn () => $admin->update(['status' => 'inactive']));
            });
            $tokens->revokeAllFor('tenant', $admin->id);
            $admin->deviceTokens()->delete();
            app(PhoneCheck::class)->forget($admin);
            app(SignInInvites::class)->forget($admin);
            $action = 'company.admin_removed';
        } else {
            $history->using(null, 'Admin role removed by the platform', fn () => $admin->update(['role' => Role::from($data['role'])]));
            // They stay signed in: the server checks the new role on every request, and
            // their apps reload their permissions within seconds.
            $action = 'company.admin_demoted';
        }
        app(AuditTrail::class)->record($action, $tenant, null, ['employee_code' => $admin->employee_code, 'name' => $admin->name, 'role' => $data['role']]);

        return response()->json(['admin' => $this->row($admin->fresh())]);
    }

    private function enter(Request $request, Tenant $tenant): void
    {
        abort_unless($request->user()->canAccessTenant($tenant), 403, __('You do not have permission to do this.'));
        $this->tenancy->initialize($tenant);
    }

    /**
     * @return array{id: int, employee_code: string, name: string, email: ?string, role: string, status: string}
     */
    private function row(User $user): array
    {
        return ['id' => $user->id, 'employee_code' => $user->employee_code, 'name' => $user->name, 'email' => $user->email, 'role' => $user->role->value, 'status' => $user->status];
    }
}
