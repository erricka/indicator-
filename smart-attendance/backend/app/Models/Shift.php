<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use App\Models\Concerns\ShapesCalendar;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * A working day made of one or more timetables; the gaps between them are rest
 * (e.g. Morning 08–12, rest 12–13, Afternoon 13–17).
 *
 * @property int $id
 * @property bool $is_default
 */
#[Connection('tenant')]
#[Fillable(['name', 'color', 'is_default'])]
class Shift extends Model
{
    use Audited, ShapesCalendar;

    public function auditName(): string
    {
        return 'shift';
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['is_default' => 'boolean'];
    }

    public function timetables(): BelongsToMany
    {
        return $this->belongsToMany(Timetable::class)->withPivot('position')->orderBy('shift_timetable.position')->orderBy('timetables.start_time');
    }

    public function scheduledMinutes(): int
    {
        return $this->timetables->sum(fn (Timetable $t) => $t->durationMinutes());
    }
}
