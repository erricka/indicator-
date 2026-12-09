<?php

namespace App\Services;

use App\Enums\CheckinVerification;
use App\Enums\LeaveApproval;
use App\Enums\LeaveResetBasis;
use App\Models\Setting;
use App\Tenancy\TenantManager;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;

/**
 * Company settings with defaults from config/tenancy.php.
 */
class TenantSettings
{
    /** @var array<string, mixed>|null */
    private ?array $cache = null;

    private ?string $cachedFor = null;

    /** Settings stored encrypted at rest. */
    private const SECRETS = ['telegram_bot_token'];

    /** Ways an office punch can be proven, in the order they are tried. */
    public const CHECKIN_METHODS = ['gps', 'ip', 'qr'];

    public function __construct(private TenantManager $tenancy) {}

    /**
     * The company these settings currently belong to, if one is initialised.
     */
    public function companyId(): ?string
    {
        return $this->tenancy->current()?->id;
    }

    public function get(string $key): mixed
    {
        return $this->all()[$key] ?? null;
    }

    /**
     * @return array<string, mixed>
     */
    public function all(): array
    {
        $tenantId = $this->tenancy->tenant()->id;
        if ($this->cache === null || $this->cachedFor !== $tenantId) {
            $this->cache = array_merge(
                config('tenancy.defaults'),
                $this->revealSecrets(Setting::query()->pluck('value', 'key')->all()),
            );
            $this->cachedFor = $tenantId;
        }

        return $this->cache;
    }

    /**
     * @param  array<string, mixed>  $values
     */
    public function put(array $values): void
    {
        foreach ($values as $key => $value) {
            // An empty value (e.g. a cleared Telegram chat ID) removes the setting.
            if ($value === null) {
                Setting::query()->whereKey($key)->delete();

                continue;
            }
            if (in_array($key, self::SECRETS, true) && is_string($value) && $value !== '') {
                $value = Crypt::encryptString($value);
            }
            Setting::query()->updateOrCreate(['key' => $key], ['value' => $value]);
        }
        $this->cache = null;
    }

    /**
     * Decrypts secret settings. A value saved before encryption was added is
     * still plain text; it is returned as is and encrypted on the next save.
     *
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    private function revealSecrets(array $values): array
    {
        foreach (self::SECRETS as $key) {
            if (isset($values[$key]) && is_string($values[$key]) && $values[$key] !== '') {
                try {
                    $values[$key] = Crypt::decryptString($values[$key]);
                } catch (DecryptException) {
                    // legacy plain-text value
                }
            }
        }

        return $values;
    }

    public function timezone(): string
    {
        return $this->tenancy->tenant()->timezone;
    }

    /**
     * @return list<int> 0 = Sunday … 6 = Saturday
     */
    public function weekendDays(): array
    {
        return array_map('intval', (array) $this->get('weekend_days'));
    }

    /**
     * Working days with the morning only, e.g. Saturday in a company that works Saturday
     * mornings. A weekend day is never a half day.
     *
     * @return list<int> 0 = Sunday … 6 = Saturday
     */
    public function halfDays(): array
    {
        return array_values(array_diff(array_map('intval', (array) ($this->get('half_days') ?? [])), $this->weekendDays()));
    }

    /**
     * Working days with the afternoon only. A weekend day or a morning-only day is never
     * an afternoon-only day.
     *
     * @return list<int> 0 = Sunday … 6 = Saturday
     */
    public function afternoonDays(): array
    {
        return array_values(array_diff(array_map('intval', (array) ($this->get('afternoon_days') ?? [])), $this->weekendDays(), $this->halfDays()));
    }

    /**
     * How an office punch is proven: the methods HR ticked (gps, ip, qr) and whether
     * all of them are needed or any one is enough. A company that only ever saved the
     * older single choice (checkin_verification) gets the same rule expressed this way.
     *
     * @return array{methods: list<string>, require_all: bool}
     */
    public function checkinMethods(): array
    {
        $methods = array_values(array_intersect(self::CHECKIN_METHODS, (array) $this->get('checkin_methods')));
        if ($methods !== []) {
            return ['methods' => $methods, 'require_all' => count($methods) > 1 && (bool) $this->get('checkin_require_all')];
        }

        return match (CheckinVerification::tryFrom((string) $this->get('checkin_verification')) ?? CheckinVerification::GpsOrIp) {
            CheckinVerification::Gps => ['methods' => ['gps'], 'require_all' => false],
            CheckinVerification::Ip => ['methods' => ['ip'], 'require_all' => false],
            CheckinVerification::GpsOrIp => ['methods' => ['gps', 'ip'], 'require_all' => false],
            CheckinVerification::GpsAndIp => ['methods' => ['gps', 'ip'], 'require_all' => true],
            CheckinVerification::Qr => ['methods' => ['qr'], 'require_all' => false],
        };
    }

    /**
     * The nearest single choice, for app versions that only know one (`rules.verification`).
     *
     * @param  list<string>  $methods
     */
    public static function legacyVerification(array $methods, bool $requireAll): CheckinVerification
    {
        $gps = in_array('gps', $methods, true);
        $ip = in_array('ip', $methods, true);
        $qr = in_array('qr', $methods, true);
        if (($requireAll && $qr) || (! $gps && ! $ip)) {
            return CheckinVerification::Qr;
        }
        if ($gps && $ip) {
            return $requireAll ? CheckinVerification::GpsAndIp : CheckinVerification::GpsOrIp;
        }

        return $gps ? CheckinVerification::Gps : CheckinVerification::Ip;
    }

    public function verification(): CheckinVerification
    {
        ['methods' => $methods, 'require_all' => $all] = $this->checkinMethods();

        return self::legacyVerification($methods, $all);
    }

    public function maxGpsAccuracy(): int
    {
        return (int) $this->get('max_gps_accuracy_meters');
    }

    public function leaveApproval(): LeaveApproval
    {
        return LeaveApproval::tryFrom((string) $this->get('leave_approval')) ?? LeaveApproval::Head;
    }

    public function leaveResetBasis(): LeaveResetBasis
    {
        return LeaveResetBasis::from((string) $this->get('leave_reset_basis'));
    }
}
