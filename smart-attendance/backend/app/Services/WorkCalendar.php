<?php

namespace App\Services;

use App\Models\Holiday;
use App\Models\ScheduleOverride;
use App\Models\Shift;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Carbon\CarbonPeriod;
use Illuminate\Support\Collection;

/**
 * Answers "is this a working day for this person, and on which shift?" using
 * weekend days, public/company holidays and roster changes (days off, make-up
 * work days, shift swaps). Results are memoised for the request.
 */
class WorkCalendar
{
    /** @var array<int, Collection<string, Holiday>> */
    private array $holidaysByYear = [];

    /** @var array<int, Collection<int, ScheduleOverride>> */
    private array $overridesByUser = [];

    private ?Shift $defaultShift = null;

    private bool $defaultShiftLoaded = false;

    /** @var array<int, Shift> */
    private array $shifts = [];

    public function __construct(private TenantSettings $settings) {}

    /**
     * @return array{date: string, working: bool, reason: ?string, holiday: ?string, shift: ?Shift}
     */
    public function day(User $user, CarbonInterface $date): array
    {
        $key = $date->toDateString();
        // Before someone started (hire date, else the day their account was made) nothing is expected of them.
        if ($key < $this->startDate($user)) {
            return ['date' => $key, 'working' => false, 'reason' => 'not_started', 'holiday' => null, 'shift' => null];
        }
        $override = $this->overrideFor($user, $key);
        $holiday = $this->holiday($key);
        $weekend = in_array($date->dayOfWeek, $this->settings->weekendDays(), true);

        if ($override?->kind === 'day_off') {
            return ['date' => $key, 'working' => false, 'reason' => 'day_off', 'holiday' => null, 'shift' => null];
        }
        $forcedWork = $override?->kind === 'work_day';
        if ($holiday !== null && ! $forcedWork) {
            return ['date' => $key, 'working' => false, 'reason' => 'holiday', 'holiday' => app()->getLocale() === 'km' && $holiday->local_name ? $holiday->local_name : $holiday->name, 'shift' => null];
        }
        if ($weekend && ! $forcedWork) {
            return ['date' => $key, 'working' => false, 'reason' => 'weekend', 'holiday' => null, 'shift' => null];
        }

        $shift = $override?->shift_id ? $this->shift($override->shift_id) : $this->baseShift($user);

        return ['date' => $key, 'working' => $shift !== null, 'reason' => $shift === null ? 'no_shift' : null, 'holiday' => null, 'shift' => $shift];
    }

    /**
     * Working dates for a person in an inclusive range (used to count leave days).
     *
     * @return list<string>
     */
    public function workingDates(User $user, CarbonInterface $from, CarbonInterface $to): array
    {
        $dates = [];
        foreach (CarbonPeriod::create($from->toDateString(), $to->toDateString()) as $date) {
            if ($this->day($user, CarbonImmutable::instance($date))['working']) {
                $dates[] = $date->toDateString();
            }
        }

        return $dates;
    }

    public function holiday(string $date): ?Holiday
    {
        $year = (int) substr($date, 0, 4);
        $this->holidaysByYear[$year] ??= Holiday::query()->whereYear('date', $year)->get()->keyBy(fn (Holiday $h) => $h->date->toDateString());

        return $this->holidaysByYear[$year]->get($date);
    }

    public function forget(): void
    {
        $this->holidaysByYear = [];
        $this->overridesByUser = [];
        $this->defaultShiftLoaded = false;
        $this->shifts = [];
    }

    private function startDate(User $user): string
    {
        if ($user->hire_date !== null) {
            return $user->hire_date->toDateString();
        }

        return $user->created_at?->setTimezone($this->settings->timezone())->toDateString() ?? '0000-00-00';
    }

    private function baseShift(User $user): ?Shift
    {
        if ($user->shift_id) {
            return $this->shift($user->shift_id);
        }
        $departmentShift = $user->department?->default_shift_id;
        if ($departmentShift) {
            return $this->shift($departmentShift);
        }
        if (! $this->defaultShiftLoaded) {
            $this->defaultShift = Shift::query()->where('is_default', true)->with('timetables')->first();
            $this->defaultShiftLoaded = true;
        }

        return $this->defaultShift;
    }

    private function shift(int $id): ?Shift
    {
        return $this->shifts[$id] ??= Shift::query()->with('timetables')->find($id);
    }

    /**
     * A person's own override wins over their department's.
     */
    private function overrideFor(User $user, string $date): ?ScheduleOverride
    {
        $this->overridesByUser[$user->id] ??= ScheduleOverride::query()
            ->where(fn ($q) => $q->where('user_id', $user->id)->when($user->department_id, fn ($w) => $w->orWhere('department_id', $user->department_id)))
            ->orderByRaw('user_id is null')
            ->orderByDesc('id')
            ->get();

        return $this->overridesByUser[$user->id]->first(
            fn (ScheduleOverride $o) => $o->start_date->toDateString() <= $date && $o->end_date->toDateString() >= $date,
        );
    }
}
