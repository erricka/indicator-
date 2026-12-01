<?php

namespace App\Models;

use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One change made by a platform owner (see App\Services\AuditTrail).
 *
 * @property int $id
 * @property ?string $tenant_id
 * @property string $action
 * @property ?array<string, mixed> $before
 * @property ?array<string, mixed> $after
 */
#[Connection('central')]
#[Fillable(['actor_id', 'actor_name', 'tenant_id', 'action', 'subject_type', 'subject_id', 'subject_label', 'before', 'after', 'ip', 'user_agent', 'created_at'])]
class PlatformAuditEntry extends Model
{
    use StoresTimesInUtc;

    protected $table = 'platform_audit_logs';

    public const UPDATED_AT = null;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['before' => 'array', 'after' => 'array', 'created_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<Tenant, $this>
     */
    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
