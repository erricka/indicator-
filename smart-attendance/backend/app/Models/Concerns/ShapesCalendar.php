<?php

namespace App\Models\Concerns;

use App\Services\WorkCalendar;

/**
 * For records that decide working days (holidays, roster changes, shifts,
 * sessions): any change makes every WorkCalendar drop what it has memoised.
 */
trait ShapesCalendar
{
    public static function bootShapesCalendar(): void
    {
        static::saved(fn () => WorkCalendar::changed());
        static::deleted(fn () => WorkCalendar::changed());
    }
}
