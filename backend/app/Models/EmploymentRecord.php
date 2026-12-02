<?php

namespace App\Models;

use App\Models\Concerns\ShapesCalendar;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One period of a person's job: unit, position, role, shift and status
 * (see App\Services\EmploymentHistory).
 *
 * @property int $id
 * @property int $user_id
 * @property Carbon $effective_from
 * @property ?Carbon $effective_to
 */
#[Connection('tenant')]
#[Fillable([
    'user_id', 'department_id', 'department_name', 'position', 'role', 'shift_id', 'shift_name', 'status',
    'effective_from', 'effective_to', 'reason', 'changed_by', 'created_at',
])]
class EmploymentRecord extends Model
{
    use ShapesCalendar, StoresTimesInUtc;

    /** The person's columns whose changes start a new period. */
    public const TRACKED = ['department_id', 'position', 'role', 'shift_id', 'status'];

    protected $table = 'employment_history';

    public const UPDATED_AT = null;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['effective_from' => 'date', 'effective_to' => 'date', 'created_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function changedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'changed_by')->withTrashed();
    }
}
