<?php

namespace App\Http\Controllers\Api\V1;

use App\Auth\JwtService;
use App\Auth\TokenIssuer;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\TokenRequest;
use App\Http\Resources\TenantResource;
use App\Http\Resources\UserResource;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Services\AuditTrail;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(private TokenIssuer $tokens, private TenantManager $tenancy) {}

    /**
     * OAuth2 token endpoint (password and refresh_token grants).
     */
    public function token(TokenRequest $request): JsonResponse
    {
        return $request->input('grant_type') === 'refresh_token'
            ? $this->refresh($request)
            : $this->password($request);
    }

    public function logout(Request $request): JsonResponse
    {
        $refresh = (string) $request->input('refresh_token', '');
        if ($refresh !== '') {
            [$scope, $secret] = $this->tokens->parse($refresh);
            $this->tokens->revokeFamily($scope === 'central' ? 'central' : 'tenant', $secret);
        }

        return response()->json(['message' => __('Signed out.')]);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user instanceof SuperAdmin) {
            return response()->json(['type' => 'super_admin', 'user' => ['id' => $user->id, 'name' => $user->name, 'email' => $user->email, 'role' => 'super_admin']]);
        }

        return response()->json([
            'type' => 'tenant',
            'user' => new UserResource($user->load('department')),
            'tenant' => new TenantResource($this->tenancy->tenant()),
        ]);
    }

    /**
     * Personal preferences; for now the app language, which also sets the
     * language of the notifications this person receives.
     */
    public function updateMe(Request $request): JsonResponse
    {
        $data = $request->validate(['language' => ['required', Rule::in(['en', 'km'])]]);
        $user = $request->user();
        abort_if($user instanceof SuperAdmin, 422, 'Platform owners have no app language.');
        $user->forceFill(['language' => $data['language']])->save();

        return $this->me($request);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)],
        ]);
        $user = $request->user();
        abort_unless(Hash::check($validated['current_password'], $user->password), 422, 'Your current password is incorrect.');

        $user->forceFill(['password' => $validated['password'], 'must_change_password' => false])->save();
        if ($user instanceof User) {
            app(AuditTrail::class)->record('employee.password_changed', $user);
        }
        $this->tokens->revokeAllFor($user instanceof SuperAdmin ? 'central' : 'tenant', $user->id);

        return response()->json(['message' => __('Password changed. Please sign in again on your other devices.')]);
    }

    /**
     * JSON Web Key Set so other company systems can verify our tokens (SSO).
     */
    public function jwks(JwtService $jwt): JsonResponse
    {
        return response()->json($jwt->jwks())->header('Cache-Control', 'public, max-age=3600');
    }

    private function password(TokenRequest $request): JsonResponse
    {
        $company = trim((string) $request->input('company', ''));
        $username = trim((string) $request->input('username'));
        $password = (string) $request->input('password');
        $client = $request->input('client');

        if ($company === '') {
            $admin = SuperAdmin::query()->whereRaw('lower(email) = ?', [mb_strtolower($username)])->first();
            if ($admin === null || ! Hash::check($password, $admin->password)) {
                return $this->invalidGrant(__('Email or password is incorrect.'));
            }
            $admin->forceFill(['last_login_at' => now()])->save();

            return response()->json($this->tokens->forSuperAdmin($admin, $client, $request->ip(), $request->userAgent())
                + ['user' => ['id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'role' => 'super_admin']]);
        }

        $tenant = Tenant::query()->where('code', mb_strtolower($company))->first();
        if ($tenant === null) {
            return $this->invalidGrant(__('Company, employee ID or password is incorrect.'));
        }
        if ($tenant->isExpired()) {
            return response()->json(['error' => 'subscription_expired', 'message' => __("This company's subscription has expired. Contact your provider.")], 403);
        }
        if (! $tenant->isActive()) {
            return response()->json(['error' => 'account_suspended', 'message' => __('This company account is suspended. Contact your provider.')], 403);
        }

        $this->tenancy->initialize($tenant);
        $user = User::query()
            ->where(fn ($q) => $q->whereRaw('lower(employee_code) = ?', [mb_strtolower($username)])
                ->orWhereRaw('lower(email) = ?', [mb_strtolower($username)]))
            ->first();
        if ($user === null || ! Hash::check($password, $user->password)) {
            return $this->invalidGrant(__('Company, employee ID or password is incorrect.'));
        }
        if ($user->status !== 'active') {
            return response()->json(['error' => 'account_disabled', 'message' => __('Your account is disabled. Contact HR.')], 403);
        }
        $user->forceFill(['last_login_at' => now()])->save();

        return response()->json($this->tokens->forTenantUser($tenant, $user, $client, $request->ip(), $request->userAgent()) + [
            'user' => new UserResource($user->load('department')),
            'tenant' => new TenantResource($tenant),
        ]);
    }

    private function refresh(TokenRequest $request): JsonResponse
    {
        [$scope, $secret] = $this->tokens->parse((string) $request->input('refresh_token'));
        $client = $request->input('client');

        if ($scope === 'central') {
            $record = $this->tokens->consume('central', $secret);
            $admin = SuperAdmin::query()->findOrFail($record->user_id);

            return response()->json($this->tokens->forSuperAdmin($admin, $client, $request->ip(), $request->userAgent(), $record->family_id));
        }

        $tenant = Tenant::query()->find($scope);
        if ($tenant === null || ! $tenant->isActive()) {
            return $this->invalidGrant(__('The refresh token is invalid.'));
        }
        $this->tenancy->initialize($tenant);
        $record = $this->tokens->consume('tenant', $secret);
        $user = User::query()->active()->find($record->user_id);
        if ($user === null) {
            return $this->invalidGrant(__('The refresh token is invalid.'));
        }

        return response()->json($this->tokens->forTenantUser($tenant, $user, $client, $request->ip(), $request->userAgent(), $record->family_id));
    }

    private function invalidGrant(string $message): JsonResponse
    {
        return response()->json(['error' => 'invalid_grant', 'message' => $message], 401);
    }
}
