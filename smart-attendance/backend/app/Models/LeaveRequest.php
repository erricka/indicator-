<?php

namespace App\Models;

use App\Enums\LeaveApproval;
use App\Enums\RequestStatus;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A request for leave over a date range (or half a day).
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'leave_type_id', 'start_date', 'end_date', 'part', 'start_time', 'end_time', 'days', 'reason', 'substitute_id', 'substitute_status', 'substitute_responded_at', 'substitute_note', 'attachment_path', 'status', 'approver_id', 'approval_route', 'stage', 'head_approved_by', 'head_approved_at', 'head_note', 'decided_by', 'decided_at', 'response_note'])]
class LeaveRequest extends Model
{
    use StoresTimesInUtc;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'start_date' => 'date',
            'end_date' => 'date',
            'decided_at' => 'datetime',
            'head_approved_at' => 'datetime',
            'substitute_responded_at' => 'datetime',
            'approval_route' => LeaveApproval::class,
            'days' => 'float',
            'status' => RequestStatus::class,
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** The head who approved before HR (route "head then HR"). */
    public function headApprover(): BelongsTo
    {
        return $this->belongsTo(User::class, 'head_approved_by');
    }

    /** Waiting on HR (the company's admins), not the unit head. */
    public function waitsForHr(): bool
    {
        return $this->status === RequestStatus::Pending && $this->stage === 'hr';
    }

    /** The colleague who covers while the requester is away. */
    public function substitute(): BelongsTo
    {
        return $this->belongsTo(User::class, 'substitute_id');
    }

    /** Waiting for the chosen substitute to accept (or for a new choice after they declined). */
    public function waitsForSubstitute(): bool
    {
        return $this->status === RequestStatus::Pending && $this->stage === 'substitute';
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    public function decider(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by');
    }

    public function leaveType(): BelongsTo
    {
        return $this->belongsTo(LeaveType::class);
    }
}
