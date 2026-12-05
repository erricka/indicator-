<?php

namespace App\Models;

use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One change made by someone in the company (see App\Services\AuditTrail).
 *
 * @property int $id
 * @property ?int $actor_id
 * @property string $action
 * @property ?array<string, mixed> $before
 * @property ?array<string, mixed> $after
 */
#[Connection('tenant')]
#[Fillable(['actor_id', 'actor_name', 'action', 'subject_type', 'subject_id', 'subject_label', 'before', 'after', 'ip', 'user_agent', 'created_at'])]
class AuditEntry extends Model
{
    use StoresTimesInUtc;

    protected $table = 'audit_logs';

    public const UPDATED_AT = null;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['before' => 'array', 'after' => 'array', 'created_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }
}
