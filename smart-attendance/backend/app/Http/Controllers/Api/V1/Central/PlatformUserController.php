<?php

namespace App\Http\Controllers\Api\V1\Central;

use App\Auth\TokenIssuer;
use App\Enums\PlatformPermission;
use App\Enums\PlatformRole;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\SuperAdmin;
use App\Services\AuditTrail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Owner portal users, managed by owners only (the route needs users.manage, which is
 * never given to a sub-admin). Nobody can switch themselves off or change their own
 * role, and the last active owner always stays.
 */
class PlatformUserController extends Controller
{
    public function __construct(private TokenIssuer $tokens, private AuditTrail $audit) {}

    public function index(): JsonResponse
    {
        $users = SuperAdmin::query()->with('tenants:id,code,name')->orderByRaw("case when role = 'owner' then 0 else 1 end")->orderBy('name')->get();

        return response()->json([
            'data' => $users->map(fn (SuperAdmin $u) => $this->present($u))->values(),
            'permissions' => array_map(fn (PlatformPermission $p) => $p->value, PlatformPermission::grantable()),
        ]);
    }

    /**
     * Adds a portal user. Without a password one is made up and shown once.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->rules() + [
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:190', function (string $attribute, mixed $value, \Closure $fail) {
                if (SuperAdmin::query()->whereRaw('lower(email) = ?', [mb_strtolower((string) $value)])->exists()) {
                    $fail(__('This email is already used by another portal user.'));
                }
            }],
            'role' => ['required', Rule::enum(PlatformRole::class)],
        ]);
        $generated = empty($data['password']) ? Str::password(14, symbols: false) : null;
        $role = PlatformRole::from($data['role']);

        $user = DB::connection('central')->transaction(function () use ($data, $role, $generated, $request) {
            $user = SuperAdmin::query()->create([
                'name' => $data['name'], 'email' => mb_strtolower($data['email']), 'password' => $data['password'] ?? $generated,
                'role' => $role, 'status' => $data['status'] ?? SuperAdmin::STATUS_ACTIVE, 'created_by' => $request->user()->id,
                'permissions' => $role === PlatformRole::Owner ? [] : $this->permissionsFrom($data['permissions'] ?? null),
                'all_tenants' => $role === PlatformRole::Owner || ($data['all_tenants'] ?? false),
            ]);
            if ($role === PlatformRole::SubAdmin) {
                $user->tenants()->sync($data['tenant_ids'] ?? []);
            }

            return $user;
        });
        $this->audit->record('platform_user.created', $user, null, $this->auditable($user->load('tenants:id,code')));

        return response()->json(['data' => $this->present($user), 'password' => $generated], 201);
    }

    public function update(Request $request, SuperAdmin $platformUser): JsonResponse
    {
        $data = $request->validate($this->rules() + [
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'email' => ['sometimes', 'required', 'email', 'max:190', function (string $attribute, mixed $value, \Closure $fail) use ($platformUser) {
                if (SuperAdmin::query()->whereRaw('lower(email) = ?', [mb_strtolower((string) $value)])->whereKeyNot($platformUser->id)->exists()) {
                    $fail(__('This email is already used by another portal user.'));
                }
            }],
            'role' => ['sometimes', 'required', Rule::enum(PlatformRole::class)],
        ]);
        $actor = $request->user();
        $role = isset($data['role']) ? PlatformRole::from($data['role']) : $platformUser->role;
        $status = $data['status'] ?? $platformUser->status;

        if ($actor->is($platformUser) && ($role !== $platformUser->role || $status !== $platformUser->status)) {
            throw new ApiException('CANNOT_CHANGE_SELF', 'You cannot change your own role or switch yourself off.', 422);
        }
        $losesOwner = $platformUser->isOwner() && $platformUser->isActive() && ($role !== PlatformRole::Owner || $status !== SuperAdmin::STATUS_ACTIVE);
        if ($losesOwner && SuperAdmin::query()->where('role', PlatformRole::Owner)->where('status', SuperAdmin::STATUS_ACTIVE)->whereKeyNot($platformUser->id)->doesntExist()) {
            throw new ApiException('LAST_OWNER', 'There must always be an active owner.', 422);
        }

        $before = $this->auditable($platformUser->load('tenants:id,code'));
        DB::connection('central')->transaction(function () use ($platformUser, $data, $role, $status) {
            $platformUser->fill(array_filter([
                'name' => $data['name'] ?? null,
                'email' => isset($data['email']) ? mb_strtolower($data['email']) : null,
                'password' => $data['password'] ?? null,
            ], fn ($v) => $v !== null));
            $platformUser->role = $role;
            $platformUser->status = $status;
            if ($role === PlatformRole::Owner) {
                $platformUser->permissions = [];
                $platformUser->all_tenants = true;
            } else {
                if (array_key_exists('permissions', $data)) {
                    $platformUser->permissions = $this->permissionsFrom($data['permissions']);
                } elseif ($platformUser->getOriginal('role') === PlatformRole::Owner) {
                    $platformUser->permissions = $this->permissionsFrom(null);
                }
                if (array_key_exists('all_tenants', $data) || $platformUser->getOriginal('role') === PlatformRole::Owner) {
                    $platformUser->all_tenants = (bool) ($data['all_tenants'] ?? false);
                }
                if (array_key_exists('tenant_ids', $data)) {
                    $platformUser->tenants()->sync($data['tenant_ids'] ?? []);
                }
            }
            $platformUser->save();
        });
        // A switched-off user, a new role or a new password ends their sessions.
        if ($platformUser->wasChanged(['status', 'role', 'password', 'email'])) {
            $this->tokens->revokeAllFor('central', $platformUser->id);
        }
        $after = $this->auditable($platformUser->fresh()->load('tenants:id,code'));
        $changed = array_keys(array_filter($after, fn ($v, $k) => $before[$k] !== $v, ARRAY_FILTER_USE_BOTH));
        if ($changed !== [] || isset($data['password'])) {
            $this->audit->record('platform_user.updated', $platformUser, array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed)) + (isset($data['password']) ? ['password' => '••••••'] : []));
        }

        return response()->json(['data' => $this->present($platformUser->fresh())]);
    }

    /**
     * Gives the user a new made-up password (shown once) and signs them out everywhere.
     */
    public function resetPassword(SuperAdmin $platformUser): JsonResponse
    {
        $password = Str::password(14, symbols: false);
        $platformUser->forceFill(['password' => $password])->save();
        $this->tokens->revokeAllFor('central', $platformUser->id);
        $this->audit->record('platform_user.password_reset', $platformUser, null, ['email' => $platformUser->email]);

        return response()->json(['password' => $password]);
    }

    /**
     * @return array<string, mixed>
     */
    private function rules(): array
    {
        return [
            'password' => ['nullable', 'string', Password::min(10)],
            'status' => ['sometimes', Rule::in([SuperAdmin::STATUS_ACTIVE, SuperAdmin::STATUS_INACTIVE])],
            'permissions' => ['sometimes', 'nullable', 'array'],
            'permissions.*' => ['string', Rule::in(array_map(fn (PlatformPermission $p) => $p->value, PlatformPermission::grantable()))],
            'all_tenants' => ['sometimes', 'boolean'],
            'tenant_ids' => ['sometimes', 'nullable', 'array'],
            'tenant_ids.*' => ['uuid', Rule::exists('central.tenants', 'id')],
        ];
    }

    /**
     * Only permissions an owner can give; the defaults when none are named.
     *
     * @param  list<string>|null  $values
     * @return list<string>
     */
    private function permissionsFrom(?array $values): array
    {
        $grantable = array_map(fn (PlatformPermission $p) => $p->value, PlatformPermission::grantable());
        $values ??= array_map(fn (PlatformPermission $p) => $p->value, PlatformPermission::defaults());

        return array_values(array_intersect($grantable, $values));
    }

    /**
     * @return array<string, mixed>
     */
    private function present(SuperAdmin $user): array
    {
        $user->loadMissing('tenants:id,code,name');

        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role->value,
            'status' => $user->status,
            'permissions' => $user->platformPermissions(),
            'all_tenants' => $user->seesAllTenants(),
            'tenants' => $user->tenants->map(fn ($t) => ['id' => $t->id, 'code' => $t->code, 'name' => $t->name])->values(),
            'last_login_at' => $user->last_login_at?->toIso8601String(),
            'created_at' => $user->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function auditable(SuperAdmin $user): array
    {
        return [
            'name' => $user->name, 'email' => $user->email, 'role' => $user->role->value, 'status' => $user->status,
            'permissions' => $user->isOwner() ? ['*'] : array_values($user->permissions ?? []),
            'all_tenants' => $user->seesAllTenants(),
            'tenants' => $user->tenants->pluck('code')->sort()->values()->all(),
        ];
    }
}
