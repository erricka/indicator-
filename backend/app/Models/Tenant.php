<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A company hosted on the platform. Each tenant has its own Postgres database.
 *
 * @property string $id
 * @property string $name
 * @property string $code
 * @property string $database
 * @property string $status
 * @property string $timezone
 * @property string $country_code
 */
#[Connection('central')]
#[Fillable(['name', 'code', 'database', 'status', 'timezone', 'country_code', 'contact_name', 'contact_email', 'plan', 'max_employees', 'max_admins', 'expires_at', 'settings'])]
class Tenant extends Model
{
    use Audited;
    use HasUuids;

    public function auditName(): string
    {
        return 'company';
    }

    public function auditLabel(): ?string
    {
        return "{$this->name} ({$this->code})";
    }

    public const STATUS_PROVISIONING = 'provisioning';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_SUSPENDED = 'suspended';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'settings' => 'array',
            'max_employees' => 'integer',
            'max_admins' => 'integer',
            'expires_at' => 'date',
        ];
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE && ! $this->isExpired();
    }

    /**
     * The subscription ended (the expiry date itself is still usable).
     */
    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->endOfDay()->isPast();
    }
}
