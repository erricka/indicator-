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
    public function monthlyCsv(Collection $users, CarbonImmutable $month): string
    {
        $header = ['Employee ID', 'Name', 'Department', 'Position', 'Scheduled days', 'Working days to date', 'Present', 'Absent',
            'Late (times)', 'Late (min)', 'Early leave (times)', 'Early leave (min)', 'Missing punches', 'Leave days', 'Holidays',
            'Worked (h:mm)', 'Overtime (h:mm)', 'Attendance %'];
        $lines = [$header];
        foreach ($this->monthly($users, $month) as $r) {
            $lines[] = [
                $r['user']['employee_code'], $r['user']['name'], $r['user']['department'], $r['user']['position'],
                $r['scheduled_days'], $r['working_days_to_date'], $r['present_days'], $r['absent_days'],
                $r['late_count'], $r['late_minutes'], $r['early_count'], $r['early_minutes'], $r['missing_punches'],
                $r['leave_days'], $r['holidays'], $this->hm($r['worked_minutes']), $this->hm($r['overtime_minutes']),
                $r['attendance_rate'] === null ? '' : round($r['attendance_rate'] * 100, 1),
            ];
        }

        return $this->csv($lines);
    }

    /**
     * CSV with every day for every person (the detailed timesheet).
     *
     * @param  Collection<int, User>  $users
     */
    public function dailyCsv(Collection $users, CarbonImmutable $from, CarbonImmutable $to): string
    {
        $lines = [['Date', 'Employee ID', 'Name', 'Department', 'Status', 'Holiday / leave', 'Punches', 'Late (min)', 'Early (min)', 'Worked (h:mm)', 'Overtime (h:mm)']];
        $days = $this->days($users, $from, $to);
        foreach (CarbonPeriod::create($from->toDateString(), $to->toDateString()) as $date) {
            foreach ($users as $user) {
                $d = $days[$user->id][$date->toDateString()];
                $lines[] = [
                    $d['date'], $user->employee_code, $user->name, $user->department?->name, $d['status'],
                    $d['holiday'] ?? ($d['leave']['name'] ?? ''),
                    collect($d['punches'])->map(fn ($p) => strtoupper($p['type']).' '.$p['time'].($p['status'] !== 'normal' ? " ({$p['status']})" : ''))->implode(' | '),
                    $d['late_minutes'], $d['early_minutes'], $this->hm($d['worked_minutes']), $this->hm($d['overtime_minutes']),
                ];
            }
        }

        return $this->csv($lines);
    }

    /**
     * @param  Collection<int, AttendancePunch>  $punches
     * @return array<string, mixed>
     */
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
            ])->values()->all(),
            'worked_minutes' => $this->attendance->workedMinutes($punches, $key === $now->toDateString() ? $now : null),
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
        $isToday = $key === $now->toDateString();
        if ($punches->isEmpty()) {
            if ($isToday) {
                $first = $sessions->first();
                $deadline = CarbonImmutable::parse($key.' '.$first->start_time, $tz)->addMinutes($first->late_grace_minutes);

                return ['status' => $now->lessThan($deadline) ? 'not_yet' : 'absent'] + $base;
            }

            return ['status' => $leave !== null ? 'leave' : 'absent'] + $base;
        }

        $missing = 0;
        $open = false;
        foreach ($sessions as $t) {
            $end = CarbonImmutable::parse($key.' '.$t->end_time, $tz);
            $hasIn = $punches->contains(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::In);
            $hasOut = $punches->contains(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::Out);
            $finished = ! $isToday || $now->greaterThan($end->addMinutes($t->checkout_closes_after));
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
            $open && $isToday => 'in_progress',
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

    /**
     * @param  list<list<mixed>>  $lines
     */
    private function csv(array $lines): string
    {
        $handle = fopen('php://temp', 'r+');
        fwrite($handle, "\xEF\xBB\xBF"); // UTF-8 BOM so Excel shows Khmer names correctly
        foreach ($lines as $line) {
            fputcsv($handle, array_map(fn ($v) => is_string($v) && preg_match('/^[=+\-@]/', $v) ? "'".$v : $v, $line), escape: '');
        }
        rewind($handle);

        return (string) stream_get_contents($handle);
    }
}
