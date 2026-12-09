<?php

namespace App\Services;

use App\Enums\LeaveApproval;
use App\Enums\LeaveResetBasis;
use App\Enums\RequestStatus;
use App\Exceptions\ApiException;
use App\Models\LeaveBalance;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

/**
 * Leave entitlements, day counting and the request flow.
 *
 * Balances renew each year (on 1 January or on the hire anniversary, per
 * company setting). A new row is created for every period — older periods are
 * kept as history, never reset in place or deleted.
 */
class LeaveService
{
    public function __construct(
        private TenantSettings $settings,
        private WorkCalendar $calendar,
        private ApprovalWorkflow $approvals,
        private LeaveLedger $ledger,
    ) {}

    /**
     * The entitlement period containing a date.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function period(User $user, CarbonImmutable $date): array
    {
        if ($this->settings->leaveResetBasis() === LeaveResetBasis::HireAnniversary && $user->hire_date !== null) {
            $hire = CarbonImmutable::parse($user->hire_date->toDateString());
            $start = $hire->setYear($date->year);
            if ($start->greaterThan($date)) {
                $start = $start->subYear();
            }

            return [$start, $start->addYear()->subDay()];
        }

        return [$date->startOfYear(), $date->endOfYear()->startOfDay()];
    }

    public function balance(User $user, LeaveType $type, CarbonImmutable $date): LeaveBalance
    {
        [$start, $end] = $this->period($user, $date);

        $balance = LeaveBalance::query()->firstOrCreate(
            ['user_id' => $user->id, 'leave_type_id' => $type->id, 'period_start' => $start->toDateString()],
            ['period_end' => $end->toDateString(), 'entitled_days' => $type->days_per_year, 'used_days' => 0],
        );
        if ($balance->wasRecentlyCreated) {
            $this->ledger->opened($balance);
        }

        return $balance;
    }

    /**
     * Creates the current period's balances for everyone who does not have
     * them yet (run daily; this is the yearly reset).
     *
     * @return int Balances created.
     */
    public function rollover(?CarbonImmutable $date = null): int
    {
        $date ??= CarbonImmutable::now($this->settings->timezone())->startOfDay();
        $types = LeaveType::query()->where('active', true)->get();
        $created = 0;
        User::query()->active()->orderBy('id')->each(function (User $user) use ($types, $date, &$created) {
            foreach ($types as $type) {
                $created += $this->balance($user, $type, $date)->wasRecentlyCreated ? 1 : 0;
            }
        });

        return $created;
    }

    /**
     * Balance summary per leave type for the period containing `$date`.
     *
     * @return list<array<string, mixed>>
     */
    public function summary(User $user, ?CarbonImmutable $date = null): array
    {
        $date ??= CarbonImmutable::now($this->settings->timezone());
        $pending = LeaveRequest::query()->where('user_id', $user->id)->where('status', RequestStatus::Pending)
            ->selectRaw('leave_type_id, sum(days) as days')->groupBy('leave_type_id')->pluck('days', 'leave_type_id');

        return LeaveType::query()->where('active', true)->orderBy('position')->get()->map(function (LeaveType $type) use ($user, $date, $pending) {
            $balance = $this->balance($user, $type, $date);

            return [
                'balance_id' => $balance->id,
                'leave_type_id' => $type->id,
                'name' => $type->name,
                'code' => $type->code,
                'color' => $type->color,
                'is_paid' => $type->is_paid,
                'requires_attachment' => $type->requires_attachment,
                'period_start' => $balance->period_start->toDateString(),
                'period_end' => $balance->period_end->toDateString(),
                'entitled' => $balance->entitled_days,
                'used' => $balance->used_days,
                'pending' => round((float) ($pending[$type->id] ?? 0), 2),
                'remaining' => $balance->remainingDays(),
            ];
        })->values()->all();
    }

    /**
     * Working days a request takes. Full days skip weekends, holidays and days
     * off. Morning / afternoon use the shift's first / other sessions; "time"
     * counts the hours as a share of that day's scheduled hours.
     */
    public function countDays(User $user, CarbonImmutable $start, CarbonImmutable $end, string $part, ?string $from = null, ?string $to = null): float
    {
        if ($part === 'full') {
            return (float) count($this->calendar->workingDates($user, $start, $end));
        }
        if (! $start->isSameDay($end)) {
            throw new ApiException('INVALID_LEAVE', 'Half-day and hourly leave must be on a single day.');
        }
        $day = $this->calendar->day($user, $start);
        if (! $day['working']) {
            return 0.0;
        }
        $sessions = $day['shift']->timetables;
        $total = max(1, $sessions->sum(fn ($t) => $t->durationMinutes()));

        if ($part === 'am' || $part === 'pm') {
            if ($sessions->count() < 2) {
                return 0.5;
            }
            $morning = $sessions->first()->durationMinutes();
            $minutes = $part === 'am' ? $morning : $total - $morning;

            return round($minutes / $total, 2);
        }

        if ($from === null || $to === null || $to <= $from) {
            throw new ApiException('INVALID_LEAVE', 'Choose a start and end time.');
        }
        $overlap = 0;
        foreach ($sessions as $t) {
            $a = max($this->minutes($from), $this->minutes($t->start_time));
            $b = min($this->minutes($to), $this->minutes($t->end_time));
            $overlap += max(0, $b - $a);
        }

        return round($overlap / $total, 2);
    }

    /**
     * @param  array{leave_type_id: int, start_date: string, end_date: string, part?: string, start_time?: ?string, end_time?: ?string, reason?: ?string}  $data
     */
    public function submit(User $user, array $data, UploadedFile|string|null $attachment = null): LeaveRequest
    {
        $type = LeaveType::query()->where('active', true)->findOrFail($data['leave_type_id']);
        $start = CarbonImmutable::parse($data['start_date']);
        $end = CarbonImmutable::parse($data['end_date']);
        $part = $data['part'] ?? 'full';
        if ($end->lessThan($start)) {
            throw new ApiException('INVALID_LEAVE', 'The end date is before the start date.');
        }
        if ($type->min_service_months > 0 && $user->hire_date !== null) {
            $eligibleFrom = CarbonImmutable::parse($user->hire_date->toDateString())->addMonthsNoOverflow($type->min_service_months);
            if ($start->lessThan($eligibleFrom)) {
                throw new ApiException('NOT_ELIGIBLE', ':type is open after :months month(s) of service, from :date.', 422, ['type' => __($type->name), 'months' => $type->min_service_months, 'date' => $eligibleFrom->toDateString()]);
            }
        }
        if ($type->requires_attachment && $attachment === null) {
            throw new ApiException('ATTACHMENT_REQUIRED', ':type needs a supporting document.', 422, ['type' => __($type->name)]);
        }

        $days = $this->countDays($user, $start, $end, $part, $data['start_time'] ?? null, $data['end_time'] ?? null);
        if ($days <= 0) {
            throw new ApiException('NO_WORKING_DAYS', 'Those dates have no working time.');
        }

        $overlaps = LeaveRequest::query()->where('user_id', $user->id)
            ->whereIn('status', [RequestStatus::Pending, RequestStatus::Approved])
            ->whereDate('start_date', '<=', $end->toDateString())
            ->whereDate('end_date', '>=', $start->toDateString())
            ->get()
            ->contains(fn (LeaveRequest $r) => $part === 'full' || $r->part === 'full' || $r->part === $part || $r->part === 'time' || $part === 'time');
        if ($overlaps) {
            throw new ApiException('OVERLAPPING_LEAVE', 'You already have leave on some of those days.', 409);
        }

        $summary = collect($this->summary($user, $start))->firstWhere('leave_type_id', $type->id);
        $available = $summary['remaining'] - $summary['pending'];
        if ($days > $available + 0.001) {
            throw new ApiException('INSUFFICIENT_LEAVE', 'Only :days day(s) of :type left.', 422, ['days' => $available, 'type' => __($type->name)]);
        }

        $route = $this->settings->leaveApproval();
        $request = LeaveRequest::query()->create([
            'user_id' => $user->id,
            'leave_type_id' => $type->id,
            'start_date' => $start->toDateString(),
            'end_date' => $end->toDateString(),
            'part' => $part,
            'start_time' => $part === 'time' ? $data['start_time'] : null,
            'end_time' => $part === 'time' ? $data['end_time'] : null,
            'days' => $days,
            'reason' => $data['reason'] ?? null,
            'attachment_path' => app(FileStore::class)->keep($user, 'leave_attachment', $attachment),
            'status' => RequestStatus::Pending,
            'approval_route' => $route,
            'stage' => $route === LeaveApproval::Hr ? 'hr' : 'head',
            'approver_id' => $route === LeaveApproval::Hr ? null : $this->approvals->approverFor($user)?->id,
        ]);

        $summary = fn () => $this->describe($request, $type);
        $route === LeaveApproval::Hr
            ? $this->approvals->sentToHr($request, $user, 'leave', $summary)
            : $this->approvals->submitted($request, $user, 'leave', $summary);

        return $request;
    }

    public function decide(LeaveRequest $request, User $actor, bool $approve, ?string $note): LeaveRequest
    {
        $type = $request->leaveType;
        if ($request->waitsForHr() && ! $actor->isAdmin()) {
            throw new ApiException('WAITING_FOR_HR', 'This request is waiting for HR approval.', 403);
        }
        // Head then HR: a head's approval sends it on to HR; HR (an admin) gives the final word.
        if ($approve && $request->approval_route === LeaveApproval::HeadThenHr && ! $actor->isAdmin()) {
            return $this->approvals->passToHr($request, $actor, $note, 'leave', fn () => $this->describe($request, $type));
        }

        return $this->approvals->decide($request, $actor, $approve, $note, 'leave', fn () => $this->describe($request, $type), function (LeaveRequest $r) use ($actor) {
            $balance = $this->balance($r->user, $r->leaveType, CarbonImmutable::parse($r->start_date->toDateString()));
            $this->ledger->use($balance, (float) $r->days, $r, $actor);
        });
    }

    /**
     * Pending: the requester withdraws. Approved: an admin can revoke it and
     * the days go back to the balance.
     */
    public function cancel(LeaveRequest $request, User $actor): LeaveRequest
    {
        if ($request->status === RequestStatus::Approved && $actor->isAdmin()) {
            DB::connection('tenant')->transaction(function () use ($request, $actor) {
                $balance = $this->balance($request->user, $request->leaveType, CarbonImmutable::parse($request->start_date->toDateString()));
                $this->ledger->giveBack($balance, (float) $request->days, $request, $actor);
                $request->forceFill(['status' => RequestStatus::Cancelled, 'decided_by' => $actor->id, 'decided_at' => now()])->save();
            });

            return $request;
        }

        return $this->approvals->cancel($request, $actor);
    }

    public function describe(LeaveRequest $request, LeaveType $type): string
    {
        $locale = app()->getLocale();
        $range = $request->start_date->isSameDay($request->end_date)
            ? $request->start_date->locale($locale)->translatedFormat('D j M')
            : $request->start_date->locale($locale)->translatedFormat('j M').' – '.$request->end_date->locale($locale)->translatedFormat('j M');
        $part = match ($request->part) {
            'am' => ' ('.__('morning').')',
            'pm' => ' ('.__('afternoon').')',
            'time' => ' ('.substr((string) $request->start_time, 0, 5).'–'.substr((string) $request->end_time, 0, 5).')',
            default => '',
        };

        return mb_strtolower(__($type->name))." {$range}{$part}";
    }

    private function minutes(string $time): int
    {
        [$h, $m] = array_map('intval', explode(':', $time));

        return $h * 60 + $m;
    }
}
