<?php

namespace App\Services;

use App\Enums\PunchType;
use App\Enums\RequestStatus;
use App\Models\AttendancePunch;
use App\Models\LeaveRequest;
use App\Models\OvertimeRequest;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Support\Collection;

/**
 * Turns punches, leave, overtime and the work calendar into per-day statuses
 * and summaries. Weekends, public holidays and days off are never counted as
 * working days or absences.
 */
class ReportService
{
    /** Statuses that mean the person turned up. */
    public const PRESENT = ['present', 'late', 'early', 'incomplete', 'in_progress'];

    public function __construct(
        private WorkCalendar $calendar,
        private AttendanceService $attendance,
        private TenantSettings $settings,
    ) {}

    /**
     * Per-person, per-day statuses for a date range.
     *
     * @param  Collection<int, User>  $users
     * @return array<int, array<string, array<string, mixed>>> user id → date → day
     */
    public function days(Collection $users, CarbonImmutable $from, CarbonImmutable $to): array
    {
        $ids = $users->pluck('id');
        $now = CarbonImmutable::now($this->settings->timezone());
        $punches = AttendancePunch::query()->whereIn('user_id', $ids)
            ->whereBetween('work_date', [$from->toDateString(), $to->toDateString()])
            ->with('location:id,name,code')
            ->orderBy('punched_at')->get()
            ->groupBy(fn (AttendancePunch $p) => $p->user_id.'|'.$p->work_date->toDateString());
        $leaves = LeaveRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Approved)
            ->whereDate('start_date', '<=', $to->toDateString())->whereDate('end_date', '>=', $from->toDateString())
            ->with('leaveType:id,name,code,color')->get()->groupBy('user_id');
        $overtime = OvertimeRequest::query()->whereIn('user_id', $ids)->where('status', RequestStatus::Approved)
            ->whereBetween('work_date', [$from->toDateString(), $to->toDateString()])->get()
            ->groupBy(fn (OvertimeRequest $o) => $o->user_id.'|'.$o->work_date->toDateString());

        $result = [];
        foreach ($users as $user) {
            foreach (CarbonPeriod::create($from->toDateString(), $to->toDateString()) as $date) {
                $key = $date->toDateString();
                $result[$user->id][$key] = $this->classify(
                    $user,
                    CarbonImmutable::parse($key, $this->settings->timezone()),
                    $punches->get($user->id.'|'.$key, collect()),
                    $leaves->get($user->id, collect())->first(fn (LeaveRequest $l) => $l->start_date->toDateString() <= $key && $l->end_date->toDateString() >= $key),
                    (int) $overtime->get($user->id.'|'.$key, collect())->sum('minutes'),
                    $now,
                );
            }
        }

        return $result;
    }

    /**
     * Monthly figures per person.
     *
     * @param  Collection<int, User>  $users
     * @return list<array<string, mixed>>
     */
    public function monthly(Collection $users, CarbonImmutable $month): array
    {
        $from = $month->startOfMonth();
        $today = CarbonImmutable::now($this->settings->timezone())->startOfDay();
        $to = $month->endOfMonth()->startOfDay();
        $days = $this->days($users, $from, $to);

        return $users->map(function (User $user) use ($days, $today) {
            $rows = collect($days[$user->id] ?? []);
            $past = $rows->filter(fn ($d, $date) => $date <= $today->toDateString());
            $leaveByType = $rows->whereNotNull('leave')->groupBy('leave.code')->map(fn ($g) => round($g->sum('leave.days_on_date'), 2));

            return [
                'user' => ['id' => $user->id, 'employee_code' => $user->employee_code, 'name' => $user->name, 'position' => $user->position, 'department' => $user->department?->name],
                'scheduled_days' => $rows->where('scheduled', true)->count(),
                'working_days_to_date' => $past->where('scheduled', true)->count(),
                'present_days' => $past->whereIn('status', self::PRESENT)->count(),
                'late_count' => $past->sum('late_count'),
                'late_minutes' => $past->sum('late_minutes'),
                'early_count' => $past->sum('early_count'),
                'early_minutes' => $past->sum('early_minutes'),
                'absent_days' => $past->where('status', 'absent')->count(),
                'missing_punches' => $past->sum('missing_punches'),
                'leave_days' => round($rows->sum(fn ($d) => $d['leave']['days_on_date'] ?? 0), 2),
                'leave_by_type' => $leaveByType,
                'holidays' => $rows->where('status', 'holiday')->count(),
                'worked_minutes' => $past->sum('worked_minutes'),
                'overtime_minutes' => $past->sum('overtime_minutes'),
                'attendance_rate' => ($w = $past->where('scheduled', true)->count() - $past->where('status', 'leave')->count()) > 0
                    ? round($past->whereIn('status', self::PRESENT)->where('scheduled', true)->count() / $w, 3)
                    : null,
            ];
        })->values()->all();
    }

    /** Session cell codes on the HR attendance sheet. */
    public const SHEET_CODES = ['N', 'L', 'LP', 'E', 'EP', 'F', 'FP', 'H', 'LV'];

    /**
     * One person's month as the HR attendance sheet: a row per session
     * (Morning, Afternoon, …) of every working day and public holiday up to
     * today, the late / early / forgot tallies and the attendance score.
     *
     * Cell codes: N normal, L late, E left early, F forgot to clock in/out,
     * LP / EP / FP the same with permission (the punch came from an approved
     * missed-attendance request), H public holiday, LV on leave.
     *
     * The score is 1 − (L + E + F) ÷ expected punches, where expected punches
     * = finished working days (leave days left out) × 2 × the sessions in a
     * full working day.
     *
     * @return array{
     *     user: array<string, mixed>, month: string, rows: list<array<string, mixed>>,
     *     tally: array<string, int>, working_days: int, expected_punches: int, score: ?float,
     *     leave_by_type: list<array{code: string, name: string, days: float}>
     * }
     */
    public function sheet(User $user, CarbonImmutable $month): array
    {
        $tz = $this->settings->timezone();
        $now = CarbonImmutable::now($tz);
        $from = $month->startOfMonth();
        $to = $month->endOfMonth()->startOfDay()->min($now->startOfDay());
        $punches = AttendancePunch::query()->where('user_id', $user->id)
            ->whereBetween('work_date', [$from->toDateString(), $month->endOfMonth()->toDateString()])
            ->orderBy('punched_at')->get()
            ->groupBy(fn (AttendancePunch $p) => $p->work_date->toDateString());
        $leaves = LeaveRequest::query()->where('user_id', $user->id)->where('status', RequestStatus::Approved)
            ->whereDate('start_date', '<=', $month->endOfMonth()->toDateString())->whereDate('end_date', '>=', $from->toDateString())
            ->with('leaveType:id,name,code')->get();

        $rows = [];
        $tally = array_fill_keys(['L', 'LP', 'E', 'EP', 'F', 'FP'], 0);
        $workingDays = 0;
        $sessionsPerDay = 0;
        $leaveByType = [];
        foreach (CarbonPeriod::create($from->toDateString(), $month->endOfMonth()->toDateString()) as $date) {
            $key = $date->toDateString();
            $day = $this->calendar->day($user, CarbonImmutable::parse($key, $tz));
            $leave = $leaves->first(fn (LeaveRequest $l) => $l->start_date->toDateString() <= $key && $l->end_date->toDateString() >= $key);
            if ($day['working']) {
                $sessionsPerDay = max($sessionsPerDay, $day['shift']->timetables->count());
                if ($leave !== null) {
                    $code = $leave->leaveType->code;
                    $leaveByType[$code] ??= ['code' => $code, 'name' => $leave->leaveType->name, 'days' => 0.0];
                    $leaveByType[$code]['days'] += $leave->part === 'full' ? 1.0 : (float) $leave->days;
                }
            }
            if ($key > $to->toDateString()) {
                continue;
            }

            if ($day['reason'] === 'holiday') {
                $sessions = $this->calendar->day($user, CarbonImmutable::parse($key, $tz), ignoreHoliday: true)['shift']?->timetables ?? collect();
                foreach ($sessions->sortBy('start_time') as $t) {
                    $rows[] = ['date' => $key, 'session' => $t->name, 'in' => null, 'out' => null, 'late' => 'H', 'early' => 'H', 'absent' => false, 'reason' => $day['holiday']];
                }

                continue;
            }
            if (! $day['working']) {
                continue;
            }

            $fullLeave = $leave !== null && $leave->part === 'full';
            $dayOver = $day['shift']->timetables->every(fn ($t) => $now->greaterThan($t->endOn($key, $tz)));
            if (! $fullLeave && $dayOver) {
                $workingDays++;
            }
            $dayPunches = $punches->get($key, collect());
            foreach ($day['shift']->timetables->sortBy('start_time') as $t) {
                $in = $dayPunches->first(fn (AttendancePunch $p) => $p->timetable_id === $t->id && $p->type === PunchType::In);
                $out = $dayPunches->first(fn (AttendancePunch $p) => $p->timetable_id === $t->id && $p->type === PunchType::Out);
                $end = $t->endOn($key, $tz);
                if ($fullLeave) {
                    $late = $early = 'LV';
                } else {
                    $late = $this->sheetCell($in, 'late', 'L', $now->greaterThan($end));
                    $early = $this->sheetCell($out, 'early', 'E', $t->require_checkout && $now->greaterThan($end->addMinutes($t->checkout_closes_after)));
                    if ($leave !== null && $late === 'F' && $early === 'F') {
                        $late = $early = 'LV';
                    }
                }
                foreach ([$late, $early] as $code) {
                    if ($code !== null && isset($tally[$code])) {
                        $tally[$code]++;
                    }
                }
                $notes = collect([$in?->note, $out?->note])->filter()->unique();
                $rows[] = [
                    'date' => $key,
                    'session' => $t->name,
                    'in' => $in?->punched_at->setTimezone($tz)->format('H:i'),
                    'out' => $out?->punched_at->setTimezone($tz)->format('H:i'),
                    'late' => $late,
                    'early' => $early,
                    'absent' => $late === 'F' && in_array($early, ['F', null], true),
                    'reason' => $leave !== null ? trim($leave->leaveType->name.' '.($leave->part !== 'full' ? strtoupper($leave->part) : '')) : ($notes->implode(' · ') ?: null),
                ];
            }
        }

        $expected = $workingDays * 2 * $sessionsPerDay;
        $deducted = $tally['L'] + $tally['E'] + $tally['F'];

        return [
            'user' => ['id' => $user->id, 'employee_code' => $user->employee_code, 'name' => $user->name, 'position' => $user->position, 'department' => $user->department?->name],
            'month' => $month->format('Y-m'),
            'rows' => $rows,
            'tally' => $tally,
            'working_days' => $workingDays,
            'expected_punches' => $expected,
            'score' => $expected > 0 ? round(max(0, 1 - $deducted / $expected), 3) : null,
            'leave_by_type' => array_values(array_map(fn (array $l) => ['days' => round($l['days'], 2)] + $l, $leaveByType)),
        ];
    }

    /**
     * The sheet code for one punch slot: blank while the session is still open.
     */
    private function sheetCell(?AttendancePunch $punch, string $offStatus, string $offCode, bool $closed): ?string
    {
        if ($punch === null) {
            return $closed ? 'F' : null;
        }
        $approved = $punch->source === 'correction';
        if ($punch->status === $offStatus) {
            return $approved ? $offCode.'P' : $offCode;
        }

        return $approved ? 'FP' : 'N';
    }

    /**
     * Today's figures and lists for the admin dashboard.
     *
     * @param  Collection<int, User>  $users
     * @return array<string, mixed>
     */
    public function dashboard(Collection $users, CarbonImmutable $date): array
    {
        $days = $this->days($users, $date, $date);
        $rows = $users->map(fn (User $u) => ['user' => $u, 'day' => $days[$u->id][$date->toDateString()]]);
        $count = fn (array $statuses) => $rows->filter(fn ($r) => in_array($r['day']['status'], $statuses, true))->count();

        return [
            'date' => $date->toDateString(),
            'totals' => [
                'active_employees' => $users->count(),
                'attended' => $count(self::PRESENT),
                'late' => $rows->filter(fn ($r) => $r['day']['late_count'] > 0)->count(),
                'on_leave' => $count(['leave']),
                'absent' => $count(['absent']),
                'not_yet' => $count(['not_yet']),
                'holiday' => $count(['holiday']),
                'day_off' => $count(['day_off', 'weekend', 'not_started']),
            ],
            'attendance' => $rows->filter(fn ($r) => in_array($r['day']['status'], self::PRESENT, true))
                ->map(fn ($r) => $this->row($r['user'], $r['day']))->values(),
            'away' => $rows->filter(fn ($r) => in_array($r['day']['status'], ['absent', 'not_yet', 'holiday', 'day_off', 'weekend', 'leave', 'not_started'], true))
                ->map(fn ($r) => $this->row($r['user'], $r['day']))->values(),
        ];
    }

    /**
     * CSV for a month: one line per person with the monthly figures.
     *
     * @param  Collection<int, User>  $users
     */
    /** Issue filters for reports: what a day (or a month) must contain to be listed. */
    public const ISSUES = ['late', 'early', 'absent', 'missing', 'leave', 'present', 'rest_day_work'];

    /**
     * Whether one day matches any of the issue filters.
     *
     * @param  array<string, mixed>  $day
     * @param  list<string>  $issues
     */
    public function dayMatches(array $day, array $issues): bool
    {
        foreach ($issues as $issue) {
            $hit = match ($issue) {
                'late' => $day['late_count'] > 0,
                'early' => $day['early_count'] > 0,
                'absent' => $day['status'] === 'absent',
                'missing' => $day['missing_punches'] > 0 || $day['status'] === 'incomplete',
                'leave' => $day['leave'] !== null,
                'present' => in_array($day['status'], self::PRESENT, true),
                'rest_day_work' => $day['status'] === 'rest_day_work',
                default => false,
            };
            if ($hit) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether a month's figures match any of the issue filters.
     *
     * @param  array<string, mixed>  $row  One row of monthly().
     * @param  list<string>  $issues
     */
    public function monthMatches(array $row, array $issues): bool
    {
        foreach ($issues as $issue) {
            $hit = match ($issue) {
                'late' => $row['late_count'] > 0,
                'early' => $row['early_count'] > 0,
                'absent' => $row['absent_days'] > 0,
                'missing' => $row['missing_punches'] > 0,
                'leave' => $row['leave_days'] > 0,
                'present' => $row['present_days'] > 0,
                default => false,
            };
            if ($hit) {
                return true;
            }
        }

        return false;
    }

    /**
     * Person × day rows for a date range: the late, early-leave, absence,
     * missing-punch and leave reports are this list filtered by issue.
     * Without filters, rest days (weekends, holidays, days off, days before
     * someone started) and days still to come are left out.
     *
     * @param  Collection<int, User>  $users
     * @param  list<string>  $issues
     * @return list<array<string, mixed>>
     */
    public function dailyReport(Collection $users, CarbonImmutable $from, CarbonImmutable $to, array $issues = [], ?string $leaveCode = null): array
    {
        $days = $this->days($users, $from, $to);
        $rows = [];
        foreach (CarbonPeriod::create($from->toDateString(), $to->toDateString()) as $date) {
            foreach ($users as $user) {
                $d = $days[$user->id][$date->toDateString()];
                if ($issues !== [] ? ! $this->dayMatches($d, $issues) : in_array($d['status'], ['weekend', 'holiday', 'day_off', 'not_started', 'upcoming'], true)) {
                    continue;
                }
                if ($leaveCode !== null && ($d['leave']['code'] ?? null) !== $leaveCode) {
                    continue;
                }
                $rows[] = $this->row($user, $d) + [
                    'date' => $d['date'], 'late_count' => $d['late_count'], 'late_minutes' => $d['late_minutes'],
                    'early_count' => $d['early_count'], 'early_minutes' => $d['early_minutes'],
                    'missing_punches' => $d['missing_punches'], 'overtime_minutes' => $d['overtime_minutes'],
                ];
            }
        }

        return $rows;
    }

    /**
     * The monthly summary as a table (header row first), for CSV and Excel.
     *
     * @param  list<array<string, mixed>>  $monthly  Rows of monthly(), already filtered.
     * @return list<list<scalar|null>>
     */
    public function monthlyTable(array $monthly): array
    {
        $lines = [['Employee ID', 'Name', 'Department', 'Position', 'Scheduled days', 'Working days to date', 'Present', 'Absent',
            'Late (times)', 'Late (min)', 'Early leave (times)', 'Early leave (min)', 'Missing punches', 'Leave days', 'Holidays',
            'Worked (h:mm)', 'Overtime (h:mm)', 'Attendance %']];
        foreach ($monthly as $r) {
            $lines[] = [
                $r['user']['employee_code'], $r['user']['name'], $r['user']['department'], $r['user']['position'],
                $r['scheduled_days'], $r['working_days_to_date'], $r['present_days'], $r['absent_days'],
                $r['late_count'], $r['late_minutes'], $r['early_count'], $r['early_minutes'], $r['missing_punches'],
                $r['leave_days'], $r['holidays'], $this->hm($r['worked_minutes']), $this->hm($r['overtime_minutes']),
                $r['attendance_rate'] === null ? null : round($r['attendance_rate'] * 100, 1),
            ];
        }

        return $lines;
    }

    /**
     * The daily timesheet as a table (header row first), for CSV and Excel.
     *
     * @param  Collection<int, User>  $users
     * @param  list<string>  $issues
     * @return list<list<scalar|null>>
     */
    public function dailyTable(Collection $users, CarbonImmutable $from, CarbonImmutable $to, array $issues = [], ?string $leaveCode = null): array
    {
        $lines = [['Date', 'Employee ID', 'Name', 'Department', 'Status', 'Holiday / leave', 'Punches', 'Late (min)', 'Early (min)', 'Worked (h:mm)', 'Overtime (h:mm)']];
        $days = $this->days($users, $from, $to);
        foreach (CarbonPeriod::create($from->toDateString(), $to->toDateString()) as $date) {
            foreach ($users as $user) {
                $d = $days[$user->id][$date->toDateString()];
                if (($issues !== [] && ! $this->dayMatches($d, $issues)) || ($leaveCode !== null && ($d['leave']['code'] ?? null) !== $leaveCode)) {
                    continue;
                }
                $lines[] = [
                    $d['date'], $user->employee_code, $user->name, $user->department?->name, $d['status'],
                    $d['holiday'] ?? ($d['leave']['name'] ?? ''),
                    collect($d['punches'])->map(fn ($p) => strtoupper($p['type']).' '.$p['time'].($p['status'] !== 'normal' ? " ({$p['status']})" : ''))->implode(' | '),
                    $d['late_minutes'], $d['early_minutes'], $this->hm($d['worked_minutes']), $this->hm($d['overtime_minutes']),
                ];
            }
        }

        return $lines;
    }

    /**
     * @param  list<list<scalar|null>>  $lines
     */
    public function csv(array $lines): string
    {
        $handle = fopen('php://temp', 'r+');
        fwrite($handle, "\xEF\xBB\xBF"); // UTF-8 BOM so Excel shows Khmer names correctly
        foreach ($lines as $line) {
            fputcsv($handle, array_map(fn ($v) => is_string($v) && preg_match('/^[=+\-@]/', $v) ? "'".$v : $v, $line), escape: '');
        }
        rewind($handle);

        return (string) stream_get_contents($handle);
    }

    private function classify(User $user, CarbonImmutable $date, Collection $punches, ?LeaveRequest $leave, int $overtime, CarbonImmutable $now): array
    {
        $key = $date->toDateString();
        $day = $this->calendar->day($user, $date);
        $tz = $this->settings->timezone();
        $leaveDays = $leave === null ? 0.0 : ($leave->part === 'full' ? 1.0 : (float) $leave->days);
        $base = [
            'date' => $key,
            'scheduled' => $day['working'],
            'holiday' => $day['holiday'],
            'shift' => $day['shift']?->name,
            'leave' => $leave === null ? null : ['code' => $leave->leaveType->code, 'name' => $leave->leaveType->name, 'color' => $leave->leaveType->color, 'part' => $leave->part, 'days_on_date' => $day['working'] ? $leaveDays : 0.0],
            'punches' => $punches->map(fn (AttendancePunch $p) => [
                'type' => $p->type->value,
                'time' => $p->punched_at->setTimezone($tz)->format('H:i'),
                'status' => $p->status,
                'timetable_id' => $p->timetable_id,
                'site' => $p->location?->code ?? $p->location?->name,
                'source' => $p->source,
                'mode' => $p->mode->value,
                'reason' => $p->status === 'late' ? $p->note : null,
            ])->values()->all(),
            'worked_minutes' => $this->attendance->workedMinutes($punches, $now),
            'overtime_minutes' => $overtime,
            'late_count' => $punches->where('type', PunchType::In)->where('status', 'late')->count(),
            'late_minutes' => (int) $punches->where('type', PunchType::In)->where('status', 'late')->sum('offset_minutes'),
            'early_count' => $punches->where('type', PunchType::Out)->where('status', 'early')->count(),
            'early_minutes' => (int) abs($punches->where('type', PunchType::Out)->where('status', 'early')->sum('offset_minutes')),
            'missing_punches' => 0,
        ];

        if (! $day['working']) {
            $status = $punches->isNotEmpty() ? 'rest_day_work' : match ($day['reason']) {
                'holiday' => 'holiday',
                'day_off' => 'day_off',
                'not_started' => 'not_started',
                default => 'weekend',
            };

            return ['status' => $status] + $base;
        }
        if ($leave !== null && $leave->part === 'full') {
            return ['status' => 'leave'] + $base;
        }
        if ($key > $now->toDateString()) {
            return ['status' => 'upcoming'] + $base;
        }

        $sessions = $day['shift']->timetables;
        if ($punches->isEmpty()) {
            // Not late yet for the first session (today, or last night's overnight session).
            $first = $sessions->sortBy('start_time')->first();
            if ($now->lessThan($first->startOn($key, $tz)->addMinutes($first->late_grace_minutes))) {
                return ['status' => 'not_yet'] + $base;
            }

            return ['status' => $leave !== null ? 'leave' : 'absent'] + $base;
        }

        $missing = 0;
        $open = false;
        foreach ($sessions as $t) {
            $end = $t->endOn($key, $tz);
            $hasIn = $punches->contains(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::In);
            $hasOut = $punches->contains(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::Out);
            $finished = $now->greaterThan($end->addMinutes($t->checkout_closes_after));
            $partLeave = $leave !== null && ($leave->part !== 'full');
            if (! $hasIn && ($finished || $now->greaterThan($end)) && ! $partLeave) {
                $missing++;
            }
            if ($t->require_checkout && ! $hasOut) {
                if ($finished && ! $partLeave) {
                    $missing++;
                } elseif ($hasIn) {
                    $open = true;
                }
            }
        }
        $base['missing_punches'] = $missing;

        $status = match (true) {
            $open => 'in_progress',
            $missing > 0 => 'incomplete',
            $base['late_count'] > 0 => 'late',
            $base['early_count'] > 0 => 'early',
            default => 'present',
        };

        return ['status' => $status] + $base;
    }

    /**
     * @param  array<string, mixed>  $day
     * @return array<string, mixed>
     */
    private function row(User $user, array $day): array
    {
        return [
            'user' => ['id' => $user->id, 'employee_code' => $user->employee_code, 'name' => $user->name, 'position' => $user->position, 'department' => $user->department?->name],
            'status' => $day['status'],
            'punches' => $day['punches'],
            'holiday' => $day['holiday'],
            'leave' => $day['leave'],
            'worked_minutes' => $day['worked_minutes'],
        ];
    }

    private function hm(int $minutes): string
    {
        return intdiv($minutes, 60).':'.str_pad((string) ($minutes % 60), 2, '0', STR_PAD_LEFT);
    }
}
