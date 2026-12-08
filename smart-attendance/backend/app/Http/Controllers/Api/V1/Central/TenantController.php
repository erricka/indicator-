<?php

namespace App\Http\Controllers\Api\V1\Central;

use App\Auth\TokenIssuer;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Central\StoreTenantRequest;
use App\Http\Requests\Central\UpdateTenantRequest;
use App\Http\Resources\TenantResource;
use App\Models\Tenant;
use App\Models\User;
use App\Services\AuditTrail;
use App\Tenancy\TenantDataReset;
use App\Tenancy\TenantManager;
use App\Tenancy\TenantProvisioner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Throwable;

/**
 * Owner portal: companies hosted on the platform. The route says which permission each
 * action needs; sub-admins only see and change the companies they look after.
 */
class TenantController extends Controller
{
    public function __construct(private TenantManager $tenancy) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        $tenants = $request->user()->limitTenants(Tenant::query())
            ->when($request->string('search')->toString(), fn ($q, $s) => $q->where(fn ($w) => $w->where('name', 'ilike', "%{$s}%")->orWhere('code', 'ilike', "%{$s}%")))
            ->when($request->string('status')->toString(), fn ($q, $status) => $q->where('status', $status))
            ->orderBy('name')
            ->paginate($request->integer('per_page', 25));

        return TenantResource::collection($tenants);
    }

    /**
     * Creates the company, its own database and its first admin.
     */
    public function store(StoreTenantRequest $request, TenantProvisioner $provisioner, AuditTrail $audit): JsonResponse
    {
        $data = $request->validated();
        // One entry once the company exists, not one per setup step.
        try {
            $result = $audit->quietly(fn () => $provisioner->create(
                collect($data)->except('admins')->all(),
                $data['admins'] ?? [],
            ));
        } catch (Throwable $e) {
            $audit->record('company.create_failed', null, null, ['code' => $data['code'], 'name' => $data['name'], 'error' => Str::limit($e->getMessage(), 300)], $data['code']);

            throw $e;
        }
        $tenant = $result['tenant'];
        $creator = $request->user();
        if (! $creator->seesAllTenants()) {
            // A sub-admin looks after the companies they create.
            $creator->tenants()->syncWithoutDetaching([$tenant->id]);
        }
        $audit->record('company.created', $tenant, null, [
            ...$tenant->only(['name', 'code', 'database', 'plan', 'max_employees', 'max_admins', 'timezone', 'country_code']),
            'expires_at' => $tenant->expires_at?->toDateString(),
            'admins' => collect($result['admins'])->map(fn (array $a) => $a['user']->employee_code)->values()->all(),
        ]);

        return response()->json([
            'data' => new TenantResource($result['tenant']),
            'admins' => collect($result['admins'])->map(fn (array $a) => [
                'id' => $a['user']->id,
                'employee_code' => $a['user']->employee_code,
                'name' => $a['user']->name,
                'email' => $a['user']->email,
                // Shown once so the operator can hand the accounts over.
                'password' => $a['password'],
            ])->values(),
        ], 201);
    }

    public function show(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorizeTenant($request, $tenant);
        $this->tenancy->initialize($tenant);
        $stats = [
            'employees' => User::query()->count(),
            'active_employees' => User::query()->active()->count(),
            // Active admins: removed ones no longer hold a seat.
            'admins' => User::query()->active()->where('role', Role::Admin)->orderBy('name')->get(['id', 'employee_code', 'name', 'email']),
        ];

        return response()->json(['data' => new TenantResource($tenant), 'stats' => $stats]);
    }

    public function update(UpdateTenantRequest $request, Tenant $tenant): TenantResource
    {
        $this->authorizeTenant($request, $tenant);
        $seats = $request->validated('max_admins');
        if ($seats !== null && $seats < $tenant->max_admins) {
            // Fewer seats than admins would leave someone holding a seat that no longer exists:
            // the owner chooses who stops being an admin first.
            $this->tenancy->initialize($tenant);
            $admins = User::query()->active()->where('role', Role::Admin)->count();
            if ($admins > $seats) {
                throw new ApiException('ADMIN_SEATS_IN_USE', ':count admins are active. Choose who stops being an admin before lowering the seats to :seats.', 422, ['count' => $admins, 'seats' => $seats]);
            }
        }
        $tenant->update($request->validated());
        Cache::forget("tenant:{$tenant->id}");

        return new TenantResource($tenant);
    }

    public function suspend(Request $request, Tenant $tenant): TenantResource
    {
        $this->authorizeTenant($request, $tenant);
        $tenant->forceFill(['status' => Tenant::STATUS_SUSPENDED])->save();
        Cache::forget("tenant:{$tenant->id}");

        return new TenantResource($tenant);
    }

    public function activate(Request $request, Tenant $tenant): TenantResource
    {
        $this->authorizeTenant($request, $tenant);
        $tenant->forceFill(['status' => Tenant::STATUS_ACTIVE])->save();
        Cache::forget("tenant:{$tenant->id}");

        return new TenantResource($tenant);
    }

    /**
     * Resets a company admin's password and signs them out everywhere. Returns
     * the new password once when it was generated.
     */
    public function resetAdminPassword(Request $request, Tenant $tenant, TokenIssuer $tokens): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['nullable', 'integer'],
            'password' => ['nullable', 'string', Password::min(8)],
        ]);
        $this->authorizeTenant($request, $tenant);
        $this->tenancy->initialize($tenant);

        $admin = User::query()->where('role', Role::Admin)
            ->when($data['user_id'] ?? null, fn ($q, $id) => $q->whereKey($id))
            ->orderBy('id')
            ->firstOrFail();

        $generated = empty($data['password']) ? Str::password(14, symbols: false) : null;
        $admin->forceFill(['password' => $data['password'] ?? $generated, 'must_change_password' => true, 'status' => 'active'])->save();
        $tokens->revokeAllFor('tenant', $admin->id);
        app(AuditTrail::class)->record('company.admin_password_reset', $tenant, null, ['employee_code' => $admin->employee_code, 'name' => $admin->name]);

        return response()->json([
            'admin' => ['id' => $admin->id, 'employee_code' => $admin->employee_code, 'name' => $admin->name],
            'password' => $generated,
        ]);
    }

    /**
     * Wipes a company's data: `scope` "attendance" (records only) or "everything" (back to a
     * fresh company, admins kept). `confirm` must repeat the company code exactly.
     */
    public function resetData(Request $request, Tenant $tenant, TenantDataReset $reset): JsonResponse
    {
        $data = $request->validate([
            'scope' => ['required', Rule::in(TenantDataReset::SCOPES)],
            'confirm' => ['required', 'string'],
        ]);
        $this->authorizeTenant($request, $tenant);
        if ($data['confirm'] !== $tenant->code) {
            throw new ApiException('CONFIRMATION_MISMATCH', 'Type the company code exactly to confirm.');
        }
        abort_if($tenant->status === Tenant::STATUS_PROVISIONING, 409, 'The company is still being set up.');

        $deleted = $reset->reset($tenant, $data['scope']);
        app(AuditTrail::class)->record('company.data_reset', $tenant, null, ['scope' => $data['scope'], 'deleted' => array_filter($deleted)]);

        return response()->json(['scope' => $data['scope'], 'deleted' => $deleted]);
    }

    /**
     * Sub-admins may only touch the companies they look after.
     */
    private function authorizeTenant(Request $request, Tenant $tenant): void
    {
        abort_unless($request->user()->canAccessTenant($tenant), 403, __('You do not have permission to do this.'));
    }
}
