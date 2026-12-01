<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use App\Models\Concerns\ShapesCalendar;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * One working session with its own clock-in and clock-out, e.g. Morning 08:00–12:00.
 *
 * @property int $id
 * @property string $name
 * @property string $start_time
 * @property string $end_time
 * @property int $checkin_opens_before
 * @property int $late_grace_minutes
 * @property int $checkout_closes_after
 * @property bool $require_checkout
 */
#[Connection('tenant')]
#[Fillable(['name', 'start_time', 'end_time', 'checkin_opens_before', 'late_grace_minutes', 'checkout_closes_after', 'require_checkout'])]
class Timetable extends Model
{
    use Audited, ShapesCalendar;

    public function auditName(): string
    {
        return 'timetable';
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'checkin_opens_before' => 'integer',
            'late_grace_minutes' => 'integer',
            'checkout_closes_after' => 'integer',
            'require_checkout' => 'boolean',
        ];
    }

    /**
     * Scheduled minutes, e.g. 240 for 08:00–12:00.
     */
    public function durationMinutes(): int
    {
        [$sh, $sm] = array_map('intval', explode(':', $this->start_time));
        [$eh, $em] = array_map('intval', explode(':', $this->end_time));

        return max(0, ($eh * 60 + $em) - ($sh * 60 + $sm));
    }
}
