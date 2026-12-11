<?php

namespace App\Services;

use App\Auth\TokenIssuer;
use App\Enums\Permission;
use App\Mail\PasswordResetCode as PasswordResetCodeMail;
use App\Models\PasswordResetCode;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Tenancy\TenantManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

/**
 * "Forgot password" for company accounts. With an email address on the account,
 * a one-time code is emailed; without one (or when the email cannot be sent),
 * the people who can reset passwords are asked to do it.
 */
class PasswordReset
{
    public function __construct(private TenantManager $tenancy, private TokenIssuer $tokens, private AuditTrail $audit) {}

    /**
     * @return 'email'|'hr'|'wait' How the person will get back in ('wait': asked again too soon).
     */
    public function request(User $user): string
    {
        $key = 'password-reset:'.$this->tenancy->tenant()->id.':'.$user->id;
        if (RateLimiter::tooManyAttempts($key, 1)) {
            return 'wait';
        }
        RateLimiter::hit($key, $user->email ? 60 : 900);

        if ($user->email && $this->canEmail()) {
            $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            DB::connection('tenant')->transaction(function () use ($user, $code) {
                PasswordResetCode::query()->where('user_id', $user->id)->whereNull('used_at')->update(['used_at' => now()]);
                PasswordResetCode::query()->create([
                    'user_id' => $user->id, 'code_hash' => Hash::make($code), 'expires_at' => now()->addMinutes(PasswordResetCode::LIFETIME),
                ]);
            });
            try {
                Mail::to($user->email)->locale($user->language ?: 'en')
                    ->send(new PasswordResetCodeMail($code, $user->name, $this->tenancy->tenant()->name, PasswordResetCode::LIFETIME));

                return 'email';
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->askHr($user);

        return 'hr';
    }

    /**
     * Sets the new password when the code is right; signs the person out everywhere.
     */
    public function reset(User $user, string $code, string $password): bool
    {
        $record = PasswordResetCode::query()->where('user_id', $user->id)->whereNull('used_at')
            ->where('expires_at', '>', now())->latest('id')->first();
        if ($record === null || $record->attempts >= PasswordResetCode::MAX_ATTEMPTS) {
            return false;
        }
        if (! Hash::check($code, $record->code_hash)) {
            $record->increment('attempts');

            return false;
        }

        DB::connection('tenant')->transaction(function () use ($user, $password, $record) {
            $record->forceFill(['used_at' => now()])->save();
            $user->forceFill(['password' => $password, 'must_change_password' => false])->save();
        });
        $this->tokens->revokeAllFor('tenant', $user->id);
        $this->audit->actingAs($user, fn () => $this->audit->record('employee.password_reset_by_code', $user));

        return true;
    }

    /**
     * A production server whose mailer only writes to the log (or keeps mail in
     * memory) cannot reach anyone: ask HR instead of promising an email.
     */
    private function canEmail(): bool
    {
        return ! app()->isProduction() || ! in_array(config('mail.default'), ['log', 'array'], true);
    }

    private function askHr(User $user): void
    {
        User::query()->active()->whereKeyNot($user->id)->get()
            ->filter(fn (User $u) => $u->hasPermission(Permission::StaffManage) || ($u->hasPermission(Permission::StaffCreate) && $u->manages($user)))
            ->each->notify(new AppNotification(
                'password.help',
                'Password reset requested',
                ':name (:code) cannot sign in and asks for a new password. Reset it on their employee page.',
                ['screen' => 'employees', 'employee_id' => $user->id],
                replace: ['name' => $user->name, 'code' => $user->employee_code],
            ));
    }
}
