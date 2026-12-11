<?php

namespace App\Models;

use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One change to a leave balance (see App\Services\LeaveLedger).
 *
 * @property int $id
 * @property string $kind
 * @property float $days
 */
#[Connection('tenant')]
#[Fillable(['leave_balance_id', 'user_id', 'leave_type_id', 'kind', 'days', 'leave_request_id', 'reason', 'actor_id', 'created_at'])]
class LeaveBalanceTransaction extends Model
{
    use StoresTimesInUtc;

    /** Kinds that change the entitlement; the others change the days used. */
    public const ENTITLEMENT_KINDS = ['grant', 'adjustment', 'policy', 'opening'];

    public const UPDATED_AT = null;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['days' => 'float', 'created_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id')->withTrashed();
    }

    /**
     * @return BelongsTo<LeaveRequest, $this>
     */
    public function leaveRequest(): BelongsTo
    {
        return $this->belongsTo(LeaveRequest::class);
    }
}
