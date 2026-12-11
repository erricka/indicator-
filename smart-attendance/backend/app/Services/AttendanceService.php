<?php

namespace App\Services;

use App\Enums\PunchType;
use App\Enums\WorkMode;
use App\Exceptions\ApiException;
use App\Models\AttendancePunch;
use App\Models\Timetable;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Notifications\TelegramReporter;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The clock-in button: works out which punch is due next (DingTalk style —
 * one check-in and one check-out per timetable session), verifies where the
 * person is, and records the punch with its evidence and status.
 */
class AttendanceService
{
    public function __construct(
        private WorkCalendar $calendar,
        private LocationVerifier $verifier,
        private TenantSettings $settings,
        private TelegramReporter $telegram,
        private FileStore $files,
    ) {}

    public function now(): CarbonImmutable
    {
        return CarbonImmutable::now($this->settings->timezone());
    }

    /**
     * Today's sessions, punches and the next action for the clock button.
     *
     * @return array<string, mixed>
     */
    public function today(User $user, ?CarbonImmutable $now = null): array
    {
        $now ??= $this->now();
        [$day, $punches] = $this->workDay($user, $now);
        $sessions = $this->sessions($day, $now);
        $next = $this->nextAction($sessions, $punches, $now, $day['working']);

        return [
            'date' => $day['date'],
            'working' => $day['working'],
            'reason' => $day['reason'],
            'holiday' => $day['holiday'],
            'shift' => $day['shift'] ? ['id' => $day['shift']->id, 'name' => $day['shift']->name] : null,
            'sessions' => $sessions->map(fn (array $s) => [
                'timetable_id' => $s['timetable']->id,
                'name' => $s['timetable']->name,
                'start' => substr($s['timetable']->start_time, 0, 5),
                'end' => substr($s['timetable']->end_time, 0, 5),
                'overnight' => $s['timetable']->endsNextDay(),
                'in' => $this->punchSummary($punches->first(fn ($p) => $p->timetable_id === $s['timetable']->id && $p->type === PunchType::In)),
                'out' => $this->punchSummary($punches->first(fn ($p) => $p->timetable_id === $s['timetable']->id && $p->type === PunchType::Out)),
            ])->values()->all(),
            'extra_punches' => $punches->whereNull('timetable_id')->map(fn ($p) => $this->punchSummary($p))->values()->all(),
            'next' => $next === null ? null : [
                'type' => $next['type']->value,
                'timetable_id' => $next['timetable']?->id,
                'label' => $next['label'],
                'open' => $next['open'],
                'opens_at' => $next['opens_at']?->toIso8601String(),
                'closes_at' => $next['closes_at']?->toIso8601String(),
                'scheduled_at' => $next['scheduled_at']?->toIso8601String(),
                'requires_reason' => ($next['requires_reason'] ?? false) || ($next['late_in'] ?? false),
                'late_minutes' => ($next['late_in'] ?? false) ? (int) floor($next['scheduled_at']->diffInMinutes($now, false)) : 0,
            ],
            'worked_minutes' => $this->workedMinutes($punches, $now),
            'rules' => [
                // Older app versions read `verification`; newer ones use `methods` and `require_all`.
                'verification' => $this->settings->verification()->value,
                ...$this->settings->checkinMethods(),
                'assigned_mode' => $this->verifier->assignedMode($user)?->value,
                'allowed_modes' => array_values((array) (($user->attendance_rules ?? [])['allowed_modes'] ?? $this->settings->get('allowed_modes'))),
                'require_selfie' => (bool) (($user->attendance_rules ?? [])['require_selfie'] ?? $this->settings->get('require_selfie')),
                'max_gps_accuracy_meters' => $this->settings->maxGpsAccuracy(),
            ],
            'locations' => $this->verifier->sitesFor($user)->map(fn ($l) => [
                'id' => $l->id, 'name' => $l->name, 'address' => $l->address, 'kind' => $l->kind,
                'latitude' => $l->latitude, 'longitude' => $l->longitude, 'radius_meters' => $l->radius_meters, 'polygon' => $l->polygon,
            ])->values()->all(),
            'server_time' => $now->toIso8601String(),
            'timezone' => $this->settings->timezone(),
        ];
    }

    /**
     * Records the next punch for this person.
     *
     * @param  array{mode?: string, latitude?: ?float, longitude?: ?float, accuracy?: ?float, mocked?: ?bool, timestamp?: ?int, qr?: ?string, expected_type?: ?string, expected_timetable_id?: ?int, device?: ?string, note?: ?string}  $input
     */
    public function punch(User $user, array $input, ?string $ip, UploadedFile|string|null $selfie = null): AttendancePunch
    {
        // One punch at a time per person: a double tap, a retried request or a
        // second phone waits here and then sees the punch the first one made,
        // so the same clock-in or clock-out is never recorded twice.
        $punch = DB::connection('tenant')->transaction(function () use ($user, $input, $ip, $selfie) {
            User::query()->whereKey($user->id)->lockForUpdate()->first();

            return $this->record($user, $input, $ip, $selfie);
        });

        $this->telegram->punch($user, $punch);
        if ($punch->status === 'late') {
            $this->tellSupervisorAboutLateness($user, $punch);
        }

        return $punch->load('location', 'timetable');
    }

    /**
     * @param  array<string, mixed>  $input
     */
    private function record(User $user, array $input, ?string $ip, UploadedFile|string|null $selfie): AttendancePunch
    {
        $now = $this->now();
        [$day, $punches] = $this->workDay($user, $now);
        $next = $this->nextAction($this->sessions($day, $now), $punches, $now, $day['working']);

        // The app says which punch its button showed. If that punch is already
        // recorded (a repeat tap, or the other phone got there first), say so.
        if (isset($input['expected_type'])) {
            $done = $punches->first(fn (AttendancePunch $p) => $p->type->value === $input['expected_type']
                && (int) ($p->timetable_id ?? 0) === (int) ($input['expected_timetable_id'] ?? 0));
            if ($done !== null) {
                throw new ApiException('ALREADY_PUNCHED', $done->type === PunchType::In ? 'You already clocked in at :time.' : 'You already clocked out at :time.', 409, ['time' => $done->punched_at->setTimezone($now->getTimezone())->format('g:i A')]);
            }
        }
        if ($next === null) {
            throw new ApiException('NOTHING_TO_PUNCH', "You're all done for today.", 409);
        }
        if (! $next['open']) {
            throw new ApiException('NOT_OPEN_YET', 'Clock-in opens at :time.', 409, ['time' => $next['opens_at']->format('g:i A')]);
        }
        if (isset($input['expected_type']) && ($input['expected_type'] !== $next['type']->value
            || (int) ($input['expected_timetable_id'] ?? 0) !== (int) ($next['timetable']?->id ?? 0))) {
            throw new ApiException('STATE_CHANGED', 'Your attendance changed on another device. Refresh and try again.', 409);
        }

        $mode = WorkMode::tryFrom($input['mode'] ?? '') ?? $this->verifier->assignedMode($user) ?? WorkMode::Office;
        $note = Str::trim((string) ($input['note'] ?? ''));
        $requiresReason = $next['requires_reason'] ?? false;
        if (($requiresReason || ($next['late_in'] ?? false)) && $note === '') {
            throw new ApiException('LATE_REASON_REQUIRED', 'Enter a reason for this late punch.', 422);
        }
        $fix = isset($input['latitude'], $input['longitude']) ? [
            'latitude' => (float) $input['latitude'],
            'longitude' => (float) $input['longitude'],
            'accuracy' => isset($input['accuracy']) ? (float) $input['accuracy'] : null,
            'mocked' => (bool) ($input['mocked'] ?? false),
            'timestamp' => $input['timestamp'] ?? null,
        ] : null;
        $verified = $this->verifier->verify($user, $mode, $fix, $ip, $input['qr'] ?? null);

        $requireSelfie = (bool) (($user->attendance_rules ?? [])['require_selfie'] ?? $this->settings->get('require_selfie'));
        if ($requireSelfie && ($selfie === null || $selfie === '')) {
            throw new ApiException('SELFIE_REQUIRED', 'Take a selfie to clock in.');
        }

        [$status, $offset] = $this->grade($next, $now);
        if ($requiresReason) {
            $status = 'late';
        }
        $selfiePath = $this->files->keep($user, 'selfie', $selfie, $day['date']);

        try {
            $punch = AttendancePunch::query()->create([
                'user_id' => $user->id,
                'work_date' => $day['date'],
                'timetable_id' => $next['timetable']?->id,
                'type' => $next['type'],
                'punched_at' => $now,
                'status' => $status,
                'offset_minutes' => $offset,
                'mode' => $mode,
                'source' => 'app',
                'verified_by' => $verified['verified_by'],
                'latitude' => $fix['latitude'] ?? null,
                'longitude' => $fix['longitude'] ?? null,
                'accuracy' => $fix['accuracy'] ?? null,
                'mocked' => $fix['mocked'] ?? false,
                'ip' => $ip,
                'device' => isset($input['device']) ? mb_substr((string) $input['device'], 0, 190) : null,
                'location_id' => $verified['location']?->id,
                'distance_meters' => $verified['distance'],
                'selfie_path' => $selfiePath,
                'note' => $note === '' ? null : $note,
            ]);
        } catch (UniqueConstraintViolationException) {
            throw new ApiException('ALREADY_PUNCHED', 'That punch is already recorded.', 409);
        }

        return $punch;
    }

    /**
     * Sends the person's supervisor (or an admin) a notification and push with the reason.
     */
    private function tellSupervisorAboutLateness(User $user, AttendancePunch $punch): void
    {
        $supervisor = app(ApprovalWorkflow::class)->approverFor($user);
        if ($supervisor === null || $supervisor->is($user)) {
            return;
        }
        $in = $punch->type === PunchType::In;
        $supervisor->notify(new AppNotification(
            $in ? 'attendance.late_in' : 'attendance.late_out',
            $in ? ':name clocked in :minutes min late' : ':name clocked out late',
            $punch->note ? 'Reason: :reason' : 'No reason given',
            ['screen' => 'team', 'user_id' => $user->id, 'punch_id' => $punch->id, 'minutes' => max(0, $punch->offset_minutes)],
            replace: ['name' => $user->name, 'minutes' => max(0, $punch->offset_minutes), 'reason' => (string) $punch->note],
        ));
    }

    /**
     * Grades a punch against its timetable: late / early / normal, with minutes.
     *
     * @param  array{type: PunchType, timetable: ?Timetable, scheduled_at: ?CarbonImmutable}  $next
     * @return array{0: string, 1: int}
     */
    public function grade(array $next, CarbonImmutable $at): array
    {
        if ($next['timetable'] === null || $next['scheduled_at'] === null) {
            return ['rest_day', 0];
        }
        $offset = (int) floor($next['scheduled_at']->diffInMinutes($at, false));
        if ($next['type'] === PunchType::In) {
            return [$offset > $next['timetable']->late_grace_minutes ? 'late' : 'normal', $offset];
        }

        return [$offset < 0 ? 'early' : 'normal', $offset];
    }

    /**
     * Grades a punch made at an arbitrary time (missed-attendance approvals, admin edits).
     *
     * @return array{0: string, 1: int}
     */
    public function gradeAt(?Timetable $timetable, PunchType $type, string $date, CarbonImmutable $at): array
    {
        if ($timetable === null) {
            return ['rest_day', 0];
        }
        $tz = $this->settings->timezone();
        $scheduled = $type === PunchType::In ? $timetable->startOn($date, $tz) : $timetable->endOn($date, $tz);

        return $this->grade(['type' => $type, 'timetable' => $timetable, 'scheduled_at' => $scheduled], $at);
    }

    /**
     * Minutes worked from punch pairs. A session without a check-out counts up to
     * now while it is still open (until its check-out window closes; for punches
     * outside a session, the same day). A session's unpaid break is taken off when
     * the person was there at the middle of the session, where breaks fall.
     *
     * @param  Collection<int, AttendancePunch>  $punches
     */
    public function workedMinutes(Collection $punches, ?CarbonImmutable $now = null): int
    {
        $tz = $this->settings->timezone();
        $total = 0;
        foreach ($punches->groupBy(fn ($p) => $p->timetable_id ?? 'rest') as $group) {
            $in = $group->first(fn ($p) => $p->type === PunchType::In);
            $out = $group->first(fn ($p) => $p->type === PunchType::Out);
            if ($in === null) {
                continue;
            }
            $t = $in->timetable_id !== null ? $in->timetable : null;
            $date = $in->work_date->toDateString();
            $end = $out?->punched_at;
            if ($end === null && $now !== null) {
                $open = $t !== null ? $now->lessThanOrEqualTo($t->endOn($date, $tz)->addMinutes($t->checkout_closes_after)) : $in->work_date->isSameDay($now);
                $end = $open ? $now : null;
            }
            if ($end === null || ! $end->greaterThan($in->punched_at)) {
                continue;
            }
            $minutes = (int) floor($in->punched_at->diffInMinutes($end));
            if ($t !== null && $t->break_minutes > 0) {
                $start = $t->startOn($date, $tz);
                $middle = $start->addSeconds((int) ($start->diffInSeconds($t->endOn($date, $tz)) / 2));
                if ($in->punched_at->lessThanOrEqualTo($middle) && $end->greaterThanOrEqualTo($middle)) {
                    $minutes = max(0, $minutes - $t->break_minutes);
                }
            }
            $total += $minutes;
        }

        return $total;
    }

    /**
     * The working day a punch now belongs to: yesterday while an overnight session
     * that started yesterday is still open for a punch, otherwise today.
     *
     * @return array{0: array{date: string, working: bool, reason: ?string, holiday: ?string, shift: mixed}, 1: Collection<int, AttendancePunch>}
     */
    private function workDay(User $user, CarbonImmutable $now): array
    {
        $punchesOn = fn (string $date) => AttendancePunch::query()->where('user_id', $user->id)->whereDate('work_date', $date)->orderBy('punched_at')->get();
        $today = $this->calendar->day($user, $now);
        $firstSession = $this->sessions($today, $now)->first();
        $yesterday = $this->calendar->day($user, $now->subDay());
        if ($yesterday['working'] && $yesterday['shift']?->timetables->contains(fn (Timetable $t) => $t->endsNextDay())) {
            $punches = $punchesOn($yesterday['date']);
            $next = $this->nextAction($this->sessions($yesterday, $now), $punches, $now, true);
            $started = $next !== null && ($next['type'] === PunchType::In
                || $punches->contains(fn ($p) => $p->timetable_id === $next['timetable']?->id && $p->type === PunchType::In));
            if ($started && $next['open'] && $next['timetable']?->endsNextDay()
                && (! ($next['requires_reason'] ?? false)
                    || ($firstSession === null && $next['type'] === PunchType::Out)
                    || ($firstSession !== null && $now->lessThan($firstSession['start']->subMinutes($firstSession['timetable']->checkin_opens_before))))) {
                return [$yesterday, $punches];
            }
        }

        return [$today, $punchesOn($today['date'])];
    }

    /**
     * @param  array{date: string, working: bool, shift: mixed}  $day
     * @return Collection<int, array{timetable: Timetable, start: CarbonImmutable, end: CarbonImmutable}>
     */
    private function sessions(array $day, CarbonImmutable $now): Collection
    {
        if (! $day['working'] || $day['shift'] === null) {
            return collect();
        }
        $tz = $now->getTimezone();

        return $day['shift']->timetables->map(fn (Timetable $t) => [
            'timetable' => $t,
            'start' => $t->startOn($day['date'], $tz->getName()),
            'end' => $t->endOn($day['date'], $tz->getName()),
        ])->sortBy('start')->values();
    }

    /**
     * The next punch due. Each session has a check-in (open from `checkin_opens_before`
     * minutes before the start and lasts through the inclusive after-end cutoff.
     * Prefer an open session over an overdue one, which requires a reason.
     *
     * @param  Collection<int, array{timetable: Timetable, start: CarbonImmutable, end: CarbonImmutable}>  $sessions
     * @param  Collection<int, AttendancePunch>  $punches
     * @return array{type: PunchType, timetable: ?Timetable, label: string, open: bool, opens_at: ?CarbonImmutable, closes_at: ?CarbonImmutable, scheduled_at: ?CarbonImmutable, requires_reason?: bool}|null
     */
    private function nextAction(Collection $sessions, Collection $punches, CarbonImmutable $now, bool $working): ?array
    {
        if (! $working || $sessions->isEmpty()) {
            $in = $punches->first(fn ($p) => $p->timetable_id === null && $p->type === PunchType::In);
            $out = $punches->first(fn ($p) => $p->timetable_id === null && $p->type === PunchType::Out);
            if ($in === null) {
                return ['type' => PunchType::In, 'timetable' => null, 'label' => 'Clock In', 'open' => true, 'opens_at' => null, 'closes_at' => null, 'scheduled_at' => null];
            }
            if ($out === null) {
                return ['type' => PunchType::Out, 'timetable' => null, 'label' => 'Clock Out', 'open' => true, 'opens_at' => null, 'closes_at' => null, 'scheduled_at' => null];
            }

            return null;
        }

        $overdue = null;
        foreach ($sessions as $index => $s) {
            $t = $s['timetable'];
            $in = $punches->first(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::In);
            $out = $punches->first(fn ($p) => $p->timetable_id === $t->id && $p->type === PunchType::Out);
            if ($out !== null || ($in !== null && ! $t->require_checkout)) {
                continue;
            }

            $isIn = $in === null;
            $opens = $isIn ? $s['start']->subMinutes($t->checkin_opens_before) : null;
            $cutoff = $s['end']->addMinutes($t->checkout_closes_after);
            $late = $now->greaterThan($cutoff);
            $nextStart = $sessions->get($index + 1)['start'] ?? null;
            if ($isIn && ! $late && $nextStart !== null && $now->greaterThanOrEqualTo($nextStart)) {
                continue;
            }
            $action = [
                'type' => $isIn ? PunchType::In : PunchType::Out,
                'timetable' => $t,
                'label' => ($isIn ? 'Clock In' : 'Clock Out')." · {$t->name}",
                'open' => $opens === null || $now->greaterThanOrEqualTo($opens),
                'opens_at' => $opens,
                'closes_at' => $cutoff,
                'scheduled_at' => $isIn ? $s['start'] : $s['end'],
                'requires_reason' => $late,
                // Clocking in after the start plus grace: the person is asked why.
                'late_in' => $isIn && ! $late && $now->greaterThan($s['start']->addMinutes($t->late_grace_minutes)),
            ];
            if (! $action['open']) {
                return $overdue ?? $action;
            }
            if (! $late) {
                return $action;
            }
            $overdue = $action;
        }

        return $overdue;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function punchSummary(?AttendancePunch $punch): ?array
    {
        if ($punch === null) {
            return null;
        }

        return [
            'id' => $punch->id,
            'type' => $punch->type->value,
            'at' => $punch->punched_at->toIso8601String(),
            'status' => $punch->status,
            'offset_minutes' => $punch->offset_minutes,
            'mode' => $punch->mode->value,
            'source' => $punch->source,
            'verified_by' => $punch->verified_by,
            'location' => $punch->location_id,
            'distance_meters' => $punch->distance_meters,
        ];
    }
}
