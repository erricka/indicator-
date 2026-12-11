<?php

namespace App\Models;

use App\Enums\RequestStatus;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A request to have extra hours on a day counted as overtime.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'work_date', 'start_time', 'end_time', 'minutes', 'reason', 'status', 'approver_id', 'decided_by', 'decided_at', 'response_note'])]
class OvertimeRequest extends Model
{
    use StoresTimesInUtc;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'work_date' => 'date',
            'decided_at' => 'datetime',
            'status' => RequestStatus::class,
            'minutes' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    public function decider(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by');
    }
}
