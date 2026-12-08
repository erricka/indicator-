<?php

namespace App\Http\Controllers\Api\V1;

use App\Auth\JwtService;
use App\Auth\TokenIssuer;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\TokenRequest;
use App\Http\Resources\TenantResource;
use App\Http\Resources\UserResource;
use App\Models\SignIn;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Services\AuditTrail;
use App\Services\PasswordReset;
use App\Services\PhoneCheck;
use App\Services\ProfilePhoto;
use App\Services\SignInInvites;
use App\Support\PhoneNumber;
use App\Support\UserAgent;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(private TokenIssuer $tokens, private TenantManager $tenancy, private PhoneCheck $phoneCheck, private SignInInvites $invites) {}

    /**
     * OAuth2 token endpoint: password and refresh_token grants, and "invite" for
     * the sign-in QR code HR shows a new employee.
     */
    public function token(TokenRequest $request): JsonResponse
    {
        return match ($request->input('grant_type')) {
            'refresh_token' => $this->refresh($request),
            'invite' => $this->invite($request),
            default => $this->password($request),
        };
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
            return response()->json(['type' => 'super_admin', 'user' => $this->platformUser($user)]);
        }

        return response()->json([
            'type' => 'tenant',
            'user' => new UserResource($user->load('department')),
            'tenant' => new TenantResource($this->tenancy->tenant()),
        ]);
    }

    /**
     * What people may change about themselves: the app language (which also sets
     * the language of their notifications) and their phone number. Name, email,
     * position and the rest are kept by HR.
     */
    public function updateMe(Request $request): JsonResponse
    {
        $data = $request->validate([
            'language' => ['sometimes', 'required', Rule::in(['en', 'km'])],
            'phone' => ['sometimes', 'nullable', 'string', 'max:30', 'regex:/^\+?[0-9][0-9 ()\-]{5,28}$/'],
        ]);
        $user = $request->user();
        abort_if($user instanceof SuperAdmin, 422, 'Platform owners have no app profile.');
        if (array_key_exists('phone', $data)) {
            $data['phone'] = PhoneNumber::normalize($data['phone']);
            if ($data['phone'] !== $user->phone && $this->phoneCheck->enabled()) {
                // The number proves who is signing in on a phone, so only HR may change it.
                throw new ApiException('PHONE_LOCKED', 'Ask HR to change your phone number.', 403);
            }
        }
        $user->forceFill($data)->save();

        return $this->me($request);
    }

    public function updatePhoto(Request $request, ProfilePhoto $photos): JsonResponse
    {
        $request->validate(['photo' => ['required_without:photo_key', 'file', 'mimes:jpg,jpeg,png,webp', 'max:8192'], 'photo_key' => ['nullable', 'string', 'max:255']]);
        abort_if($request->user() instanceof SuperAdmin, 422, 'Platform owners have no app profile.');
        $photos->set($request->user(), $request->file('photo') ?? $request->string('photo_key')->toString());

        return $this->me($request);
    }

    public function deletePhoto(Request $request, ProfilePhoto $photos): JsonResponse
    {
        abort_if($request->user() instanceof SuperAdmin, 422, 'Platform owners have no app profile.');
        $photos->remove($request->user());

        return $this->me($request);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)],
        ]);
        $user = $request->user();
        if ($user instanceof User && $user->signsInWithQrOnly()) {
            throw new ApiException('QR_SIGN_IN_ONLY', 'Staff sign in with the QR code from their supervisor, so there is no password to change.', 403);
        }
        abort_unless(Hash::check($validated['current_password'], $user->password), 422, 'Your current password is incorrect.');

        // Owner portal users have no "must change password" flag.
        $user->forceFill(['password' => $validated['password']] + ($user instanceof User ? ['must_change_password' => false] : []))->save();
        if ($user instanceof User) {
            app(AuditTrail::class)->record('employee.password_changed', $user);
        }
        $this->tokens->revokeAllFor($user instanceof SuperAdmin ? 'central' : 'tenant', $user->id);

        return response()->json(['message' => __('Password changed. Please sign in again on your other devices.')]);
    }

    /**
     * "Forgot password": emails a one-time code, or asks HR when the account has
     * no email. The answer is the same whatever happened, so it cannot be used to
     * find out which accounts exist.
     */
    public function forgotPassword(Request $request, PasswordReset $resets): JsonResponse
    {
        $data = $request->validate(['company' => ['required', 'string', 'max:63'], 'username' => ['required', 'string', 'max:190']]);
        $user = $this->companyUser($data['company'], $data['username']);
        // Staff have no password: they sign in with the QR code from their supervisor.
        if ($user !== null && ! $user->signsInWithQrOnly()) {
            $resets->request($user);
        }

        return response()->json(['message' => __('If those details match an account, we have emailed it a code. No email on the account? We have asked HR to reset your password.'), 'code_length' => 6]);
    }

    public function resetPassword(Request $request, PasswordReset $resets): JsonResponse
    {
        $data = $request->validate([
            'company' => ['required', 'string', 'max:63'],
            'username' => ['required', 'string', 'max:190'],
            'code' => ['required', 'string', 'size:6'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)],
        ]);
        $user = $this->companyUser($data['company'], $data['username']);
        if ($user === null || $user->signsInWithQrOnly() || ! $resets->reset($user, $data['code'], $data['password'])) {
            throw new ApiException('INVALID_CODE', 'That code is wrong or has expired. Ask for a new one.');
        }

        return response()->json(['message' => __('Password changed. Sign in with your new password.')]);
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
            if (! $admin->isActive()) {
                return response()->json(['error' => 'account_disabled', 'message' => __('Your account is disabled. Contact the platform owner.')], 403);
            }
            $admin->forceFill(['last_login_at' => now()])->save();

            return response()->json($this->tokens->forSuperAdmin($admin, $client, $request->ip(), $request->userAgent())
                + ['user' => $this->platformUser($admin)]);
        }

        $tenant = $this->openCompany($company, __('Company, employee ID or password is incorrect.'));
        if ($tenant instanceof JsonResponse) {
            return $tenant;
        }
        $user = User::query()
            ->where(fn ($q) => $q->whereRaw('lower(employee_code) = ?', [mb_strtolower($username)])
                ->orWhereRaw('lower(email) = ?', [mb_strtolower($username)]))
            ->first();
        if ($user?->signsInWithQrOnly()) {
            return response()->json(['error' => 'qr_sign_in_only', 'message' => __('Staff sign in by scanning the QR code from their supervisor. Ask your supervisor to show it.')], 403);
        }
        if ($user === null || ! Hash::check($password, $user->password)) {
            return $this->invalidGrant(__('Company, employee ID or password is incorrect.'));
        }

        return $this->admit($request, $tenant, $user);
    }

    /**
     * The sign-in QR code from HR: company, employee ID and a one-time code, so a
     * new employee signs in by scanning it. The phone check still applies.
     */
    private function invite(TokenRequest $request): JsonResponse
    {
        $wrong = __('This sign-in QR code is not valid any more. Ask your supervisor to show it again.');
        $tenant = $this->openCompany((string) $request->input('company'), $wrong);
        if ($tenant instanceof JsonResponse) {
            return $tenant;
        }
        $user = User::query()->whereRaw('lower(employee_code) = ?', [mb_strtolower(trim((string) $request->input('username')))])->first();
        if ($user === null || ! $this->invites->valid($user, (string) $request->input('invite_token'))) {
            return $this->invalidGrant($wrong);
        }

        return $this->admit($request, $tenant, $user, viaInvite: true);
    }

    /**
     * The company by its code, with its database selected; an error answer when it
     * does not exist or cannot be used.
     */
    private function openCompany(string $code, string $notFound): Tenant|JsonResponse
    {
        $tenant = Tenant::query()->where('code', mb_strtolower(trim($code)))->first();
        if ($tenant === null) {
            return $this->invalidGrant($notFound);
        }
        if ($tenant->isExpired()) {
            return response()->json(['error' => 'subscription_expired', 'message' => __("This company's subscription has expired. Contact your provider.")], 403);
        }
        if (! $tenant->isActive()) {
            return response()->json(['error' => 'account_suspended', 'message' => __('This company account is suspended. Contact your provider.')], 403);
        }
        $this->tenancy->initialize($tenant);

        return $tenant;
    }

    /**
     * Someone whose credentials checked out: signed in, unless their account is off or
     * they must still confirm their phone number (then the answer starts that step).
     */
    private function admit(TokenRequest $request, Tenant $tenant, User $user, bool $viaInvite = false): JsonResponse
    {
        $client = $this->clientOf($request);
        if ($user->status !== 'active') {
            return response()->json(['error' => 'account_disabled', 'message' => __('Your account is disabled. Contact HR.')], 403);
        }

        $onPhone = UserAgent::device($client, $request->userAgent(), UserAgent::touch($request)) !== 'computer';
        if ($viaInvite) {
            // The sign-in QR code is shown in person by a supervisor or HR, which already proves
            // who this is: no texted code. On a phone the session counts as checked.
            $this->invites->forget($user);
            $deviceHash = null;
            if ($onPhone && $this->phoneCheck->enabled()) {
                $deviceId = $client === 'app' ? (string) $request->input('device_id', '') : 'web:'.Str::random(40);
                $deviceHash = $deviceId === '' ? null : PhoneCheck::hashDevice($deviceId);
                if ($deviceHash !== null) {
                    $this->phoneCheck->trust($user, $deviceHash, $client === 'app' ? $request->input('platform') : 'web');
                }
            }

            return $this->signedIn($request, $tenant, $user, $client, $deviceHash);
        }

        // Computers sign in without the texted code; on phones it is asked.
        if ($onPhone && $this->phoneCheck->required($user)) {
            $deviceHash = null;
            if ($client === 'app') {
                $deviceId = (string) $request->input('device_id', '');
                if ($deviceId === '') {
                    return response()->json(['error' => 'app_update_required', 'message' => __('Please update the app to sign in.')], 403);
                }
                $deviceHash = PhoneCheck::hashDevice($deviceId);
            } else {
                // A browser has no lasting device id: this sign-in counts as its own
                // "device", so the session stays confirmed until it ends or the number changes.
                $deviceHash = PhoneCheck::hashDevice('web:'.Str::random(40));
            }
            $check = $this->phoneCheck->begin($user, $client, $deviceHash, $client === 'app' ? $request->input('platform') : 'web', $request->input('app_hash'));

            return response()->json(['error' => 'phone_number_required', 'message' => __('Enter the phone number registered to your account. We will text a code to it.')] + $check, 403);
        }

        return $this->signedIn($request, $tenant, $user, $client, null);
    }

    /**
     * Second step of signing in: the phone number the person typed. When it is the one on
     * their profile, a code is texted to it; otherwise the sign-in is refused.
     */
    public function confirmPhoneNumber(Request $request): JsonResponse
    {
        $data = $request->validate([
            'challenge' => ['required', 'string', 'max:100'],
            'phone' => ['required', 'string', 'max:30', 'regex:/^\+?[0-9][0-9 ()\-]{5,28}$/'],
        ]);
        $check = $this->phoneCheck->confirmNumber($data['challenge'], $data['phone']);

        return response()->json($check + ['message' => __('We sent a code to your phone number :phone.', ['phone' => $check['phone_hint']])]);
    }

    /**
     * Last step of signing in: the code from the text. Answers like a successful
     * password sign-in.
     */
    public function verifyPhone(Request $request): JsonResponse
    {
        $data = $request->validate([
            'challenge' => ['required', 'string', 'max:100'],
            'code' => ['required', 'string', 'size:'.PhoneCheck::CODE_LENGTH],
        ]);
        ['user' => $user, 'client' => $client, 'device_hash' => $deviceHash, 'via_invite' => $viaInvite] = $this->phoneCheck->verify($data['challenge'], $data['code']);
        if ($viaInvite) {
            $this->invites->forget($user);
        }

        return $this->signedIn($request, $this->tenancy->tenant(), $user, $client, $deviceHash);
    }

    /**
     * "app" for the installed phone app on Android or iPhone; "web" for the website and for
     * the phone app opened in a browser. Both can clock in and out.
     */
    private function clientOf(Request $request): string
    {
        return $request->input('client') === 'mobile' && in_array($request->input('platform'), ['android', 'ios'], true) ? 'app' : 'web';
    }

    public function resendPhoneCode(Request $request): JsonResponse
    {
        $data = $request->validate(['challenge' => ['required', 'string', 'max:100']]);

        return response()->json($this->phoneCheck->resend($data['challenge']));
    }

    private function signedIn(Request $request, Tenant $tenant, User $user, ?string $client, ?string $deviceHash): JsonResponse
    {
        $user->forceFill(['last_login_at' => now()])->save();
        // Remember where the sign-in came from and whether it was a phone or a computer.
        $device = UserAgent::device($client, $request->userAgent(), UserAgent::touch($request));
        SignIn::query()->create([
            'user_id' => $user->id, 'client' => $client, 'device' => $device, 'ip' => $request->ip(),
            'user_agent' => Str::limit((string) $request->userAgent(), 250, ''),
        ]);

        return response()->json($this->tokens->forTenantUser($tenant, $user, $client, $request->ip(), $request->userAgent(), null, $deviceHash, $device) + [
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
            $admin = SuperAdmin::query()->where('status', SuperAdmin::STATUS_ACTIVE)->find($record->user_id);
            if ($admin === null) {
                return $this->invalidGrant(__('The refresh token is invalid.'));
            }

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
        // A session started on a checked phone stays checked while that phone is still trusted.
        $deviceHash = $record->device_hash !== null && $this->phoneCheck->trusted($user, $record->device_hash) !== null ? $record->device_hash : null;
        // The session keeps the kind it began with: a website session cannot turn into the app's.
        $client = match ($record->client) {
            'app' => 'app',
            // Sessions from before "app" existed: the installed app's requests never come from a browser.
            'mobile' => str_contains((string) $request->userAgent(), 'Mozilla/') ? 'web' : 'app',
            default => 'web',
        };

        // The session keeps the device kind it began with (older sessions: judged now).
        $device = $record->device ?? UserAgent::device($client, $request->userAgent(), UserAgent::touch($request));

        return response()->json($this->tokens->forTenantUser($tenant, $user, $client, $request->ip(), $request->userAgent(), $record->family_id, $deviceHash, $device));
    }

    /**
     * An active person in an active company, found by employee ID or email; null otherwise.
     */
    private function companyUser(string $company, string $username): ?User
    {
        $tenant = Tenant::query()->where('code', mb_strtolower(trim($company)))->first();
        if ($tenant === null || ! $tenant->isActive() || $tenant->isExpired()) {
            return null;
        }
        $this->tenancy->initialize($tenant);
        $login = mb_strtolower(trim($username));

        return User::query()->active()
            ->where(fn ($q) => $q->whereRaw('lower(employee_code) = ?', [$login])->orWhereRaw('lower(email) = ?', [$login]))
            ->first();
    }

    /**
     * An owner portal user as the apps see them: `role` stays "super_admin" (the portal),
     * `platform_role` says owner or sub-admin and `permissions` what they may do.
     *
     * @return array<string, mixed>
     */
    private function platformUser(SuperAdmin $admin): array
    {
        return [
            'id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'role' => 'super_admin',
            'platform_role' => $admin->role->value, 'permissions' => $admin->platformPermissions(), 'all_tenants' => $admin->seesAllTenants(),
        ];
    }

    private function invalidGrant(string $message): JsonResponse
    {
        return response()->json(['error' => 'invalid_grant', 'message' => $message], 401);
    }
}
