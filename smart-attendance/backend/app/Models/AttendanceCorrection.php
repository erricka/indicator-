<?php

namespace App\Models;

use App\Enums\PunchType;
use App\Enums\RequestStatus;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A missed-attendance request: "I was at work but my punch is missing".
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'work_date', 'timetable_id', 'punch_type', 'requested_time', 'correction_type_id', 'reason', 'attachment_path', 'status', 'approver_id', 'decided_by', 'decided_at', 'response_note', 'punch_id'])]
class AttendanceCorrection extends Model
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
            'punch_type' => PunchType::class,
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

    public function correctionType(): BelongsTo
    {
        return $this->belongsTo(CorrectionType::class);
    }

    public function timetable(): BelongsTo
    {
        return $this->belongsTo(Timetable::class);
    }
}
