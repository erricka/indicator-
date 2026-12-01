<?php

namespace App\Services;

use App\Enums\RequestStatus;
use App\Exceptions\ApiException;
use App\Models\OvertimeRequest;
use App\Models\User;
use Carbon\CarbonImmutable;

/**
 * Overtime requests: staff submit the date and hours, the department head
 * approves or rejects; approved minutes count as overtime in reports.
 */
class OvertimeService
{
    public function __construct(private ApprovalWorkflow $approvals) {}

    /**
     * @param  array{work_date: string, start_time: string, end_time: string, reason: string}  $data
     */
    public function submit(User $user, array $data): OvertimeRequest
    {
        $start = CarbonImmutable::parse($data['work_date'].' '.$data['start_time']);
        $end = CarbonImmutable::parse($data['work_date'].' '.$data['end_time']);
        if ($end->lessThanOrEqualTo($start)) {
            $end = $end->addDay(); // e.g. 22:00 → 01:00
        }
        $minutes = (int) $start->diffInMinutes($end);
        if ($minutes < 15 || $minutes > 16 * 60) {
            throw new ApiException('INVALID_OVERTIME', 'Overtime must be between 15 minutes and 16 hours.');
        }

        $overlap = OvertimeRequest::query()->where('user_id', $user->id)->whereDate('work_date', $data['work_date'])
            ->whereIn('status', [RequestStatus::Pending, RequestStatus::Approved])
            ->where('start_time', '<', $data['end_time'])->where('end_time', '>', $data['start_time'])->exists();
        if ($overlap) {
            throw new ApiException('OVERLAPPING_OVERTIME', 'You already requested overtime for that time.', 409);
        }

        $request = OvertimeRequest::query()->create([
            'user_id' => $user->id,
            'work_date' => $data['work_date'],
            'start_time' => $data['start_time'],
            'end_time' => $data['end_time'],
            'minutes' => $minutes,
            'reason' => $data['reason'],
            'status' => RequestStatus::Pending,
            'approver_id' => $this->approvals->approverFor($user)?->id,
        ]);
        $this->approvals->submitted($request, $user, 'overtime', fn () => $this->describe($request));

        return $request;
    }

    public function decide(OvertimeRequest $request, User $actor, bool $approve, ?string $note): OvertimeRequest
    {
        return $this->approvals->decide($request, $actor, $approve, $note, 'overtime', fn () => $this->describe($request));
    }

    public function describe(OvertimeRequest $r): string
    {
        $hours = intdiv($r->minutes, 60).'h'.($r->minutes % 60 ? ' '.($r->minutes % 60).'m' : '');

        return __('overtime :hours on :date', ['hours' => $hours, 'date' => $r->work_date->locale(app()->getLocale())->translatedFormat('D j M')]);
    }
}
