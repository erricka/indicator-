<?php

namespace App\Models;

use App\Models\Concerns\ShapesCalendar;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A shift's sessions (and optional weekday pattern) from a date on. The version
 * in force on a day is the latest one that started on or before it.
 */
#[Connection('tenant')]
#[Fillable(['shift_id', 'effective_from', 'timetable_ids', 'weekdays', 'reason', 'changed_by'])]
class ShiftVersion extends Model
{
    use ShapesCalendar;

    public const UPDATED_AT = null;

    /** The opening version of a shift that existed before versions did, or of a new shift. */
    public const SINCE = '2000-01-01';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['effective_from' => 'date', 'timetable_ids' => 'array', 'weekdays' => 'array'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function changedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
