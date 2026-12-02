<?php

namespace App\Models;

use App\Models\Concerns\ShapesCalendar;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A unit's default shift from a date on (null: the company default).
 */
#[Connection('tenant')]
#[Fillable(['department_id', 'shift_id', 'effective_from', 'changed_by'])]
class DepartmentShift extends Model
{
    use ShapesCalendar;

    public const UPDATED_AT = null;

    protected $table = 'department_shift_history';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['effective_from' => 'date'];
    }
}
