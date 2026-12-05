<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use App\Models\Concerns\ShapesCalendar;
use Carbon\CarbonImmutable;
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
#[Fillable(['name', 'start_time', 'end_time', 'break_minutes', 'checkin_opens_before', 'late_grace_minutes', 'checkout_closes_after', 'require_checkout'])]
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
            'break_minutes' => 'integer',
            'checkin_opens_before' => 'integer',
            'late_grace_minutes' => 'integer',
            'checkout_closes_after' => 'integer',
            'require_checkout' => 'boolean',
        ];
    }

    /**
     * Scheduled minutes, e.g. 240 for 08:00–12:00 and 480 for 22:00–06:00;
     * the unpaid break is not counted.
     */
    public function durationMinutes(): int
    {
        [$sh, $sm] = array_map('intval', explode(':', $this->start_time));
        [$eh, $em] = array_map('intval', explode(':', $this->end_time));
        $span = ($eh * 60 + $em) - ($sh * 60 + $sm);

        return max(0, ($span <= 0 ? $span + 1440 : $span) - (int) $this->break_minutes);
    }

    /**
     * An overnight session (e.g. 22:00–06:00) ends on the day after it starts.
     * It belongs to the day it starts on.
     */
    public function endsNextDay(): bool
    {
        return substr((string) $this->end_time, 0, 5) <= substr((string) $this->start_time, 0, 5);
    }

    public function startOn(string $date, string $timezone): CarbonImmutable
    {
        return CarbonImmutable::parse($date.' '.$this->start_time, $timezone);
    }

    public function endOn(string $date, string $timezone): CarbonImmutable
    {
        $end = CarbonImmutable::parse($date.' '.$this->end_time, $timezone);

        return $this->endsNextDay() ? $end->addDay() : $end;
    }

    /**
     * When a punch at this clock time (HH:MM) on the session's day happened: for an
     * overnight session, times before the start are on the next calendar day.
     */
    public function at(string $date, string $time, string $timezone): CarbonImmutable
    {
        $at = CarbonImmutable::parse($date.' '.$time, $timezone);

        return $this->endsNextDay() && substr($time, 0, 5) < substr((string) $this->start_time, 0, 5) ? $at->addDay() : $at;
    }
}
