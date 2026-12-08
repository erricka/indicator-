<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Tenant;
use App\Models\TrustedDevice;
use App\Models\User;
use App\Services\Sms\SmsGateway;
use App\Support\PhoneNumber;
use App\Tenancy\TenantManager;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Throwable;

/**
 * The second step of every sign-in to a company: the person types the phone
 * number on their profile, and only when it matches is a code texted to it.
 * Phones fill the code in from the text by themselves (Android's SMS
 * Retriever, iPhone and browser one-time-code autofill); it can also be typed.
 * A phone app session that passed it is marked as from a checked phone.
 */
class PhoneCheck
{
    public const CODE_LENGTH = 6;

    public const LIFETIME_MINUTES = 10;

    public const RESEND_AFTER_SECONDS = 30;

    private const MAX_ATTEMPTS = 5;

    /** Wrong phone numbers allowed before the sign-in has to start again. */
    private const MAX_NUMBER_TRIES = 3;

    private const MAX_SENDS = 4;

    public function __construct(private TenantManager $tenancy, private ?SmsGateway $sms = null) {}

    /**
     * On when texts can be sent and the check is not switched off (PHONE_CHECK=false)
     * or skipped for the company (PHONE_CHECK_SKIP_COMPANIES=demo,…).
     */
    public function enabled(): bool
    {
        if ($this->sms === null || ! config('services.phone_check.enabled')) {
            return false;
        }
        $skip = array_filter(array_map('trim', explode(',', mb_strtolower((string) config('services.phone_check.skip_companies')))));

        $tenant = $this->tenancy->current();

        return $tenant === null || ! in_array($tenant->code, $skip, true);
    }

    /**
     * Whether this person must confirm their number to sign in: everyone, except an
     * admin who has no number on their profile (HR accounts the provider set up).
     */
    public function required(User $user): bool
    {
        return $this->enabled() && (PhoneNumber::normalize($user->phone) !== null || ! $user->isAdmin());
    }

    public static function hashDevice(string $deviceId): string
    {
        return hash('sha256', $deviceId);
    }

    /**
     * The trusted record for this phone, if it confirmed the number now on the profile.
     */
    public function trusted(User $user, string $deviceHash): ?TrustedDevice
    {
        $device = TrustedDevice::query()->where('user_id', $user->id)->where('device_hash', $deviceHash)->first();
        if ($device === null || $device->phone !== (PhoneNumber::normalize($user->phone) ?? '')) {
            return null;
        }
        $device->forceFill(['last_used_at' => now()])->save();

        return $device;
    }

    /**
     * Starts the check after the password (or sign-in QR code) was accepted. Nothing is
     * texted yet: first the person must type the number on their profile.
     *
     * `$deviceHash` is set for the installed phone app; `$viaInvite` marks a sign-in from the
     * HR sign-in QR code, which is used up once it succeeds.
     *
     * @return array{challenge: string, expires_in: int}
     */
    public function begin(User $user, string $client, ?string $deviceHash, ?string $platform, ?string $appHash, bool $viaInvite = false): array
    {
        $phone = PhoneNumber::normalize($user->phone);
        if ($phone === null) {
            throw new ApiException('phone_missing', 'There is no phone number on your profile. Ask HR to add it, then sign in again.', 403);
        }
        $challenge = Str::random(48);
        Cache::put($this->key($challenge), [
            'tenant_id' => $this->tenancy->tenant()->id, 'user_id' => $user->id, 'client' => $client, 'device_hash' => $deviceHash,
            'platform' => $platform, 'phone' => $phone, 'app_hash' => $appHash, 'attempts' => 0, 'number_tries' => 0, 'sends' => 0,
            'invite' => $viaInvite, 'confirmed' => false,
        ], now()->addMinutes(self::LIFETIME_MINUTES));

        return ['challenge' => $challenge, 'expires_in' => self::LIFETIME_MINUTES * 60];
    }

    /**
     * The number the person typed. It must be the one on their profile; then the code is
     * texted to it. After a few wrong numbers the sign-in must start again.
     *
     * @return array{challenge: string, phone_hint: string, code_length: int, resend_in: int, expires_in: int}
     */
    public function confirmNumber(string $challenge, string $typed): array
    {
        $state = $this->load($challenge);
        if ($state['confirmed']) {
            throw new ApiException('ALREADY_SENT', 'The code was already sent. Ask for a new one if it did not arrive.', 409);
        }
        if (PhoneNumber::normalize($typed) !== $state['phone']) {
            $state['number_tries']++;
            if ($state['number_tries'] >= self::MAX_NUMBER_TRIES) {
                Cache::forget($this->key($challenge));
                throw new ApiException('INVALID_CHALLENGE', 'This sign-in has expired. Please sign in again.', 410);
            }
            Cache::put($this->key($challenge), $state, now()->addMinutes(self::LIFETIME_MINUTES));
            throw new ApiException('PHONE_MISMATCH', 'This is not the phone number registered to your account. Check it, or ask HR to update your profile.', 422);
        }

        return $this->send($challenge, ['confirmed' => true] + $state);
    }

    /**
     * @return array{challenge: string, phone_hint: string, code_length: int, resend_in: int, expires_in: int}
     */
    public function resend(string $challenge): array
    {
        $state = $this->load($challenge);
        if (! $state['confirmed']) {
            throw new ApiException('PHONE_NUMBER_REQUIRED', 'Enter the phone number registered to your account first.', 409);
        }
        $wait = (int) ($state['sent_at'] + self::RESEND_AFTER_SECONDS - now()->getTimestamp());
        if ($wait > 0) {
            throw new ApiException('TOO_SOON', 'Please wait :seconds seconds before asking for another code.', 429, ['seconds' => $wait]);
        }
        if ($state['sends'] >= self::MAX_SENDS) {
            Cache::forget($this->key($challenge));
            throw new ApiException('TOO_MANY_CODES', 'Too many codes were sent. Sign in again in a few minutes.', 429);
        }

        return $this->send($challenge, $state);
    }

    /**
     * Checks the code. On success the person is returned (the company database is
     * already selected), and a phone app's phone becomes trusted.
     *
     * @return array{user: User, client: string, device_hash: ?string, via_invite: bool}
     */
    public function verify(string $challenge, string $code): array
    {
        $state = $this->load($challenge);
        if (! $state['confirmed']) {
            throw new ApiException('PHONE_NUMBER_REQUIRED', 'Enter the phone number registered to your account first.', 409);
        }
        $user = User::query()->active()->find($state['user_id']);
        if ($user === null || PhoneNumber::normalize($user->phone) !== $state['phone']) {
            Cache::forget($this->key($challenge));
            throw new ApiException('INVALID_CHALLENGE', 'This sign-in has expired. Please sign in again.', 410);
        }
        if (! Hash::check($code, $state['code_hash'])) {
            $state['attempts']++;
            if ($state['attempts'] >= self::MAX_ATTEMPTS) {
                Cache::forget($this->key($challenge));
                throw new ApiException('INVALID_CHALLENGE', 'This sign-in has expired. Please sign in again.', 410);
            }
            Cache::put($this->key($challenge), $state, now()->addMinutes(self::LIFETIME_MINUTES));
            throw new ApiException('INVALID_CODE', 'That code is wrong or has expired. Ask for a new one.');
        }
        Cache::forget($this->key($challenge));

        if ($state['device_hash'] !== null) {
            $this->trust($user, $state['device_hash'], $state['platform']);
        }
        app(AuditTrail::class)->record('employee.phone_verified', $user);

        return ['user' => $user, 'client' => $state['client'], 'device_hash' => $state['device_hash'], 'via_invite' => (bool) ($state['invite'] ?? false)];
    }

    /**
     * Counts this phone as checked for the number now on the profile: after the texted
     * code, or after a sign-in QR code shown in person.
     */
    public function trust(User $user, string $deviceHash, ?string $platform): void
    {
        if ($platform === 'web') {
            // Each website sign-in is its own "device": drop the ones nobody used for a month.
            TrustedDevice::query()->where('user_id', $user->id)->where('platform', 'web')
                ->where('last_used_at', '<', now()->subDays(max(30, (int) config('jwt.refresh_ttl_days'))))->delete();
        }
        TrustedDevice::query()->updateOrCreate(
            ['user_id' => $user->id, 'device_hash' => $deviceHash],
            // A person without a number on their profile (allowed since sign-in texts no code) is stored as ''.
            ['platform' => $platform, 'phone' => PhoneNumber::normalize($user->phone) ?? '', 'verified_at' => now(), 'last_used_at' => now()],
        );
    }

    /**
     * After HR changes someone's number, their phones must confirm the new one.
     */
    public function forget(User $user): void
    {
        TrustedDevice::query()->where('user_id', $user->id)->delete();
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array{challenge: string, phone_hint: string, code_length: int, resend_in: int, expires_in: int}
     */
    private function send(string $challenge, array $state): array
    {
        $code = str_pad((string) random_int(0, 10 ** self::CODE_LENGTH - 1), self::CODE_LENGTH, '0', STR_PAD_LEFT);
        try {
            $this->sms?->send($state['phone'], $this->message($code, $state['app_hash'] ?? null));
        } catch (Throwable $e) {
            report($e);
            throw new ApiException('SMS_FAILED', 'We could not send a text to your phone right now. Please try again in a minute.', 503);
        }
        $state = ['code_hash' => Hash::make($code), 'sent_at' => now()->getTimestamp(), 'sends' => $state['sends'] + 1] + $state;
        Cache::put($this->key($challenge), $state, now()->addMinutes(self::LIFETIME_MINUTES));

        return [
            'challenge' => $challenge,
            'phone_hint' => PhoneNumber::mask($state['phone']),
            'code_length' => self::CODE_LENGTH,
            'resend_in' => self::RESEND_AFTER_SECONDS,
            'expires_in' => self::LIFETIME_MINUTES * 60,
        ];
    }

    /**
     * Written so phones fill the code in by themselves: Android's SMS Retriever
     * looks for the app's 11-character hash, and the last line is the web
     * one-time-code format that browsers (and iPhone autofill) match to this site.
     */
    private function message(string $code, ?string $appHash): string
    {
        $brand = (string) config('app.name');
        $host = parse_url((string) config('app.url'), PHP_URL_HOST) ?: 'localhost';
        $lines = ["{$brand}: your sign-in code is {$code}. Do not share it."];
        if ($appHash) {
            $lines[] = $appHash;
        }
        $lines[] = '';
        $lines[] = "@{$host} #{$code}";

        return implode("\n", $lines);
    }

    /**
     * @return array<string, mixed>
     */
    private function load(string $challenge): array
    {
        $state = Cache::get($this->key($challenge));
        if (! is_array($state)) {
            throw new ApiException('INVALID_CHALLENGE', 'This sign-in has expired. Please sign in again.', 410);
        }
        if ($this->tenancy->current()?->id !== $state['tenant_id']) {
            $tenant = Tenant::query()->find($state['tenant_id']);
            if ($tenant === null || ! $tenant->isActive()) {
                throw new ApiException('INVALID_CHALLENGE', 'This sign-in has expired. Please sign in again.', 410);
            }
            $this->tenancy->initialize($tenant);
        }

        return $state;
    }

    private function key(string $challenge): string
    {
        return 'phone-check:'.hash('sha256', $challenge);
    }
}
