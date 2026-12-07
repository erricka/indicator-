<?php

namespace App\Services;

use App\Models\SignInInvite;
use App\Models\User;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;

/**
 * The QR code HR shows a new employee: the phone app scans it and signs them
 * in, nothing to type. The same code is shown until it is used (once) or
 * expires; the phone check by text still applies on top.
 */
class SignInInvites
{
    public const LIFETIME_DAYS = 7;

    public function __construct(private TenantManager $tenancy) {}

    /**
     * The person's current sign-in code, made when there is none.
     *
     * @return array{token: string, expires_at: CarbonImmutable}
     */
    public function for(User $user): array
    {
        $invite = SignInInvite::query()->where('user_id', $user->id)->first();
        if ($invite === null || $invite->expires_at->isPast()) {
            $invite = SignInInvite::query()->updateOrCreate(['user_id' => $user->id], [
                'nonce' => Str::random(40), 'expires_at' => now()->addDays(self::LIFETIME_DAYS),
            ]);
        }

        return ['token' => $this->token($user, $invite->nonce), 'expires_at' => CarbonImmutable::parse($invite->expires_at)];
    }

    /**
     * Whether the code is the person's current, unexpired one.
     */
    public function valid(User $user, string $token): bool
    {
        $invite = SignInInvite::query()->where('user_id', $user->id)->first();

        return $invite !== null && $invite->expires_at->isFuture() && hash_equals($this->token($user, $invite->nonce), $token);
    }

    /**
     * Once the person is signed in, or leaves, the code stops working.
     */
    public function forget(User $user): void
    {
        SignInInvite::query()->where('user_id', $user->id)->delete();
    }

    private function token(User $user, string $nonce): string
    {
        return substr(hash_hmac('sha256', "sign-in-invite|{$this->tenancy->tenant()->id}|{$user->id}|{$nonce}", (string) config('app.key')), 0, 32);
    }
}
