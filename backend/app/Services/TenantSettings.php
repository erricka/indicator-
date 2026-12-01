<?php

namespace App\Services;

use App\Enums\CheckinVerification;
use App\Enums\LeaveResetBasis;
use App\Models\Setting;
use App\Tenancy\TenantManager;

/**
 * Company settings with defaults from config/tenancy.php.
 */
class TenantSettings
{
    /** @var array<string, mixed>|null */
    private ?array $cache = null;

    private ?string $cachedFor = null;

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
                Setting::query()->pluck('value', 'key')->all(),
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
            Setting::query()->updateOrCreate(['key' => $key], ['value' => $value]);
        }
        $this->cache = null;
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

    public function verification(): CheckinVerification
    {
        return CheckinVerification::from((string) $this->get('checkin_verification'));
    }

    public function maxGpsAccuracy(): int
    {
        return (int) $this->get('max_gps_accuracy_meters');
    }

    public function leaveResetBasis(): LeaveResetBasis
    {
        return LeaveResetBasis::from((string) $this->get('leave_reset_basis'));
    }
}
