<?php

namespace App\Services;

use App\Models\Department;
use App\Models\DepartmentShift;
use App\Models\EmploymentRecord;
use App\Models\Holiday;
use App\Models\ScheduleOverride;
use App\Models\Shift;
use App\Models\ShiftVersion;
use App\Models\Timetable;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Carbon\CarbonPeriod;
use Illuminate\Support\Collection;

/**
 * Answers "is this a working day for this person, and on which shift?" using
 * weekend days, public/company holidays, roster changes (days off, make-up
 * work days, shift swaps) and schedules as they stood on that date:
 * - the person's own shift and unit come from their job history;
 * - a unit's default shift from its dated history;
 * - a shift's sessions and weekday pattern from its dated versions.
 * So a change made today never rewrites how earlier days are counted.
 *
 * Results are memoised until one of those records changes (see ShapesCalendar),
 * or another company's data is asked for.
 */
class WorkCalendar
{
    /** Bumped whenever a holiday, roster change, shift or session is saved or deleted. */
    private static int $generation = 0;

    private ?string $memoFor = null;

    /** @var array<int, Collection<string, Holiday>> */
    private array $holidaysByYear = [];

    /** @var array<int, Collection<int, ScheduleOverride>> */
    private array $overridesByUser = [];

    /** @var array<int, Collection<int, EmploymentRecord>> */
    private array $periodsByUser = [];

    /** @var array<int, Shift|null> */
    private array $shifts = [];

    /** @var Collection<int, Collection<int, ShiftVersion>>|null */
    private ?Collection $versions = null;

    /** @var Collection<int, Collection<int, DepartmentShift>>|null */
    private ?Collection $departmentShifts = null;

    /** @var Collection<int, int|null>|null */
    private ?Collection $departmentDefaults = null;

    /** @var Collection<int, Timetable>|null */
    private ?Collection $timetables = null;

    private ?int $defaultShiftId = null;

    private bool $defaultShiftLoaded = false;

    /** @var array<string, Shift> */
    private array $resolved = [];

    public function __construct(private TenantSettings $settings) {}

    /**
     * @param  bool  $ignoreHoliday  Give the shift the person would have worked had the day not been a public holiday.
     * @return array{date: string, working: bool, reason: ?string, holiday: ?string, shift: ?Shift}
     */
    public function day(User $user, CarbonInterface $date, bool $ignoreHoliday = false): array
    {
        $this->refresh();
        $key = $date->toDateString();
        // Before someone started (hire date, else the day their account was made) nothing is expected of them.
        if ($key < $this->startDate($user)) {
            return ['date' => $key, 'working' => false, 'reason' => 'not_started', 'holiday' => null, 'shift' => null];
        }
        $override = $this->overrideFor($user, $key);
        $holiday = $ignoreHoliday ? null : $this->holiday($key);

        if ($override?->kind === 'day_off') {
            return ['date' => $key, 'working' => false, 'reason' => 'day_off', 'holiday' => null, 'shift' => null];
        }
        $forcedWork = $override?->kind === 'work_day';
        if ($holiday !== null && ! $forcedWork) {
            return ['date' => $key, 'working' => false, 'reason' => 'holiday', 'holiday' => app()->getLocale() === 'km' && $holiday->local_name ? $holiday->local_name : $holiday->name, 'shift' => null];
        }

        $shift = $override?->shift_id ? $this->shiftOn($override->shift_id, $key) : $this->baseShift($user, $key);
        $pattern = $shift?->getAttribute('weekdays');
        if (is_array($pattern)) {
            // A shift with a weekday pattern decides its own working days (company weekend days do not apply).
            $ids = array_map('intval', (array) ($pattern[(string) $date->dayOfWeek] ?? []));
            if ($ids === [] && ! $forcedWork) {
                return ['date' => $key, 'working' => false, 'reason' => 'weekend', 'holiday' => null, 'shift' => null];
            }
            if ($ids !== []) {
                $shift = $this->withSessions($shift, $ids, 'd'.$date->dayOfWeek);
            }
        } elseif (in_array($date->dayOfWeek, $this->settings->weekendDays(), true) && ! $forcedWork) {
            return ['date' => $key, 'working' => false, 'reason' => 'weekend', 'holiday' => null, 'shift' => null];
        } elseif ($shift !== null && ($part = $this->partOfDay($date->dayOfWeek)) !== null) {
            // A morning-only or afternoon-only day in the company work week: the shift's sessions
            // that start before noon, or at noon and after.
            $keep = $shift->timetables->filter(fn ($t) => (substr((string) $t->start_time, 0, 5) < '12:00') === ($part === 'am'))->pluck('id')->map(fn ($id) => (int) $id)->all();
            if ($keep !== [] && count($keep) < $shift->timetables->count()) {
                $shift = $this->withSessions($shift, $keep, $part);
            }
        }

        $working = $shift !== null && $shift->timetables->isNotEmpty();

        return ['date' => $key, 'working' => $working, 'reason' => $working ? null : 'no_shift', 'holiday' => null, 'shift' => $working ? $shift : null];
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
        $this->refresh();
        $year = (int) substr($date, 0, 4);
        $this->holidaysByYear[$year] ??= Holiday::query()->whereYear('date', $year)->where('active', true)->get()->keyBy(fn (Holiday $h) => $h->date->toDateString());

        return $this->holidaysByYear[$year]->get($date);
    }

    /**
     * A shift as it stood on a date: its sessions and weekday pattern from the
     * version in force then (the shift's current set-up when it has no versions).
     */
    public function shiftOn(int $shiftId, string $date): ?Shift
    {
        $this->refresh();
        $base = $this->shift($shiftId);
        if ($base === null) {
            return null;
        }
        $version = ($this->versions()[$shiftId] ?? collect())->last(fn (ShiftVersion $v) => $v->effective_from->toDateString() <= $date);
        if ($version === null) {
            return $base;
        }

        return $this->resolved[$shiftId.'@'.$version->id] ??= $this->build($base, array_map('intval', $version->timetable_ids), $version->weekdays);
    }

    public static function changed(): void
    {
        self::$generation++;
    }

    /**
     * Drops memoised data when it may be stale: after a change, or when this
     * instance (kept by a cached controller or a worker) serves another company.
     */
    private function refresh(): void
    {
        $key = self::$generation.'@'.($this->settings->companyId() ?? '');
        if ($this->memoFor !== $key) {
            $this->forget();
            $this->memoFor = $key;
        }
    }

    public function forget(): void
    {
        $this->holidaysByYear = [];
        $this->overridesByUser = [];
        $this->periodsByUser = [];
        $this->shifts = [];
        $this->versions = null;
        $this->departmentShifts = null;
        $this->departmentDefaults = null;
        $this->timetables = null;
        $this->defaultShiftLoaded = false;
        $this->resolved = [];
    }

    private function startDate(User $user): string
    {
        if ($user->hire_date !== null) {
            return $user->hire_date->toDateString();
        }

        return $user->created_at?->setTimezone($this->settings->timezone())->toDateString() ?? '0000-00-00';
    }

    /**
     * The person's own shift on that date, else their unit's default then, else the company default.
     */
    private function baseShift(User $user, string $date): ?Shift
    {
        $period = $this->periodFor($user, $date);
        $shiftId = $period !== null ? $period->shift_id : $user->shift_id;
        $departmentId = $period !== null ? $period->department_id : $user->department_id;
        if ($shiftId) {
            return $this->shiftOn($shiftId, $date);
        }
        $unitShift = $departmentId ? $this->unitShiftOn($departmentId, $date) : null;
        if ($unitShift) {
            return $this->shiftOn($unitShift, $date);
        }
        $default = $this->defaultShiftId();

        return $default ? $this->shiftOn($default, $date) : null;
    }

    private function periodFor(User $user, string $date): ?EmploymentRecord
    {
        $this->periodsByUser[$user->id] ??= EmploymentRecord::query()->where('user_id', $user->id)->orderBy('effective_from')->orderBy('id')->get();

        return $this->periodsByUser[$user->id]->last(
            fn (EmploymentRecord $r) => $r->effective_from->toDateString() <= $date && ($r->effective_to === null || $r->effective_to->toDateString() >= $date),
        );
    }

    private function unitShiftOn(int $departmentId, string $date): ?int
    {
        $this->departmentShifts ??= DepartmentShift::query()->orderBy('effective_from')->get()->groupBy('department_id');
        $entry = ($this->departmentShifts[$departmentId] ?? collect())->last(fn (DepartmentShift $d) => $d->effective_from->toDateString() <= $date);
        if ($entry !== null) {
            return $entry->shift_id;
        }
        $this->departmentDefaults ??= Department::query()->pluck('default_shift_id', 'id');

        return $this->departmentDefaults[$departmentId] ?? null;
    }

    private function defaultShiftId(): ?int
    {
        if (! $this->defaultShiftLoaded) {
            $this->defaultShiftId = Shift::query()->where('is_default', true)->value('id');
            $this->defaultShiftLoaded = true;
        }

        return $this->defaultShiftId;
    }

    private function shift(int $id): ?Shift
    {
        if (! array_key_exists($id, $this->shifts)) {
            $this->shifts[$id] = Shift::query()->with('timetables')->find($id);
        }

        return $this->shifts[$id];
    }

    /**
     * @return Collection<int, Collection<int, ShiftVersion>>
     */
    private function versions(): Collection
    {
        return $this->versions ??= ShiftVersion::query()->orderBy('effective_from')->get()->groupBy('shift_id');
    }

    /**
     * A copy of the shift carrying the given sessions (never saved).
     *
     * @param  list<int>  $timetableIds
     * @param  array<string, list<int>>|null  $weekdays
     */
    private function build(Shift $base, array $timetableIds, ?array $weekdays): Shift
    {
        $this->timetables ??= Timetable::query()->get()->keyBy('id');
        $shift = clone $base;
        $shift->setAttribute('weekdays', $weekdays);
        $shift->setRelation('timetables', collect($timetableIds)->map(fn (int $id) => $this->timetables[$id] ?? null)->filter()->sortBy('start_time')->values());

        return $shift;
    }

    /**
     * @param  list<int>  $timetableIds
     */
    /**
     * 'am' on a morning-only day of the company work week, 'pm' on an afternoon-only day.
     */
    private function partOfDay(int $weekday): ?string
    {
        return match (true) {
            in_array($weekday, $this->settings->halfDays(), true) => 'am',
            in_array($weekday, $this->settings->afternoonDays(), true) => 'pm',
            default => null,
        };
    }

    private function withSessions(Shift $shift, array $timetableIds, string $tag): Shift
    {
        return $this->resolved[$shift->id.'#'.spl_object_id($shift).$tag] ??= $this->build($shift, $timetableIds, $shift->getAttribute('weekdays'));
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
