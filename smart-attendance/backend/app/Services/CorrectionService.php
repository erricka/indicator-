<?php

namespace App\Services;

use App\Enums\PunchType;
use App\Enums\RequestStatus;
use App\Enums\WorkMode;
use App\Exceptions\ApiException;
use App\Models\AttendanceAudit;
use App\Models\AttendanceCorrection;
use App\Models\AttendancePunch;
use App\Models\CorrectionType;
use App\Models\Timetable;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;

/**
 * Missed attendance: staff ask for a missing punch to be added (reason, optional
 * photo); the department head approves or rejects and the staff member is told.
 * Approval creates the punch, marked as a correction, with an audit entry.
 */
class CorrectionService
{
    private const MAX_DAYS_BACK = 31;

    public function __construct(
        private TenantSettings $settings,
        private WorkCalendar $calendar,
        private ApprovalWorkflow $approvals,
        private AttendanceService $attendance,
    ) {}

    /**
     * @param  array{work_date: string, timetable_id?: ?int, punch_type: string, requested_time: string, correction_type_id?: ?int, reason: string}  $data
     */
    public function submit(User $user, array $data, UploadedFile|string|null $attachment = null): AttendanceCorrection
    {
        $timezone = $this->settings->timezone();
        $today = CarbonImmutable::now($timezone)->startOfDay();
        $date = CarbonImmutable::parse($data['work_date'], $timezone)->startOfDay();
        if ($date->greaterThan($today)) {
            throw new ApiException('INVALID_DATE', 'You can only fix days that have already started.');
        }
        if ($date->lessThan($today->subDays(self::MAX_DAYS_BACK))) {
            throw new ApiException('TOO_OLD', 'That day is too far back. Ask HR to edit it.');
        }

        $timetableId = $data['timetable_id'] ?? null;
        if ($timetableId !== null) {
            $shift = $this->calendar->day($user, $date)['shift'];
            if ($shift === null || ! $shift->timetables->contains('id', $timetableId)) {
                throw new ApiException('INVALID_SESSION', 'That session is not part of your schedule on this day.');
            }
        }

        $type = isset($data['correction_type_id']) ? CorrectionType::query()->where('active', true)->findOrFail($data['correction_type_id']) : null;
        if ($type?->requires_attachment && $attachment === null) {
            throw new ApiException('ATTACHMENT_REQUIRED', ':type needs a photo or document.', 422, ['type' => __($type->name)]);
        }

        $exists = AttendancePunch::query()->where('user_id', $user->id)->whereDate('work_date', $date->toDateString())
            ->where('timetable_id', $timetableId)->where('type', $data['punch_type'])->exists();
        if ($exists) {
            throw new ApiException('ALREADY_PUNCHED', 'That punch is already recorded.', 409);
        }
        $duplicate = AttendanceCorrection::query()->where('user_id', $user->id)->whereDate('work_date', $date->toDateString())
            ->where('timetable_id', $timetableId)->where('punch_type', $data['punch_type'])->where('status', RequestStatus::Pending)->exists();
        if ($duplicate) {
            throw new ApiException('DUPLICATE_REQUEST', 'You already asked for this punch. Wait for a decision.', 409);
        }

        $correction = AttendanceCorrection::query()->create([
            'user_id' => $user->id,
            'work_date' => $date->toDateString(),
            'timetable_id' => $timetableId,
            'punch_type' => $data['punch_type'],
            'requested_time' => $data['requested_time'],
            'correction_type_id' => $type?->id,
            'reason' => $data['reason'],
            'attachment_path' => app(FileStore::class)->keep($user, 'correction_attachment', $attachment),
            'status' => RequestStatus::Pending,
            'approver_id' => $this->approvals->approverFor($user)?->id,
        ]);
        $this->approvals->submitted($correction, $user, 'correction', fn () => $this->describe($correction));

        return $correction;
    }

    public function decide(AttendanceCorrection $correction, User $actor, bool $approve, ?string $note): AttendanceCorrection
    {
        return $this->approvals->decide($correction, $actor, $approve, $note, 'correction', fn () => $this->describe($correction), function (AttendanceCorrection $c) use ($actor) {
            $date = $c->work_date->toDateString();
            $timetable = $c->timetable_id ? Timetable::query()->find($c->timetable_id) : null;
            $tz = $this->settings->timezone();
            // In an overnight session, a time before its start is on the next morning.
            $at = $timetable?->at($date, (string) $c->requested_time, $tz) ?? CarbonImmutable::parse($date.' '.$c->requested_time, $tz);
            [$status, $offset] = $this->attendance->gradeAt($timetable, $c->punch_type, $date, $at);
            $punch = AttendancePunch::query()->create([
                'user_id' => $c->user_id,
                'work_date' => $date,
                'timetable_id' => $c->timetable_id,
                'type' => $c->punch_type,
                'punched_at' => $at,
                'status' => $status,
                'offset_minutes' => $offset,
                'mode' => WorkMode::Office,
                'source' => 'correction',
                'verified_by' => 'approval',
                'note' => mb_substr($c->reason, 0, 250),
                'created_by' => $actor->id,
            ]);
            $c->forceFill(['punch_id' => $punch->id])->save();
            AttendanceAudit::query()->create([
                'punch_id' => $punch->id, 'employee_id' => $c->user_id, 'actor_id' => $actor->id,
                'action' => 'correction', 'after' => $punch->only(['work_date', 'timetable_id', 'type', 'punched_at', 'status']),
                'reason' => 'Missed attendance request #'.$c->id,
            ]);
        });
    }

    public function describe(AttendanceCorrection $c): string
    {
        return __($c->punch_type === PunchType::In ? 'missed clock-in on :date at :time' : 'missed clock-out on :date at :time', [
            'date' => $c->work_date->locale(app()->getLocale())->translatedFormat('D j M'),
            'time' => substr((string) $c->requested_time, 0, 5),
        ]);
    }
}
