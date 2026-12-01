<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use App\Models\Concerns\ShapesCalendar;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A roster change for a person or department over a date range: a day off, or a different shift.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'department_id', 'start_date', 'end_date', 'kind', 'shift_id', 'note', 'created_by'])]
class ScheduleOverride extends Model
{
    use Audited, ShapesCalendar;
    use StoresTimesInUtc;

    public function auditName(): string
    {
        return 'roster';
    }

    public function auditLabel(): ?string
    {
        return $this->kind.' · '.$this->start_date?->toDateString().' – '.$this->end_date?->toDateString();
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'start_date' => 'date',
            'end_date' => 'date',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }
}
