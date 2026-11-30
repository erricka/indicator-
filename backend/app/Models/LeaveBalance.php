<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Entitlement and usage for one person, leave type and yearly period. Past periods are kept.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'leave_type_id', 'period_start', 'period_end', 'entitled_days', 'used_days'])]
class LeaveBalance extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'period_start' => 'date',
            'period_end' => 'date',
            'entitled_days' => 'float',
            'used_days' => 'float',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function leaveType(): BelongsTo
    {
        return $this->belongsTo(LeaveType::class);
    }

    public function remainingDays(): float
    {
        return round($this->entitled_days - $this->used_days, 2);
    }
}
