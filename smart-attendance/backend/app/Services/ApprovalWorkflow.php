<?php

namespace App\Services;

use App\Enums\Permission;
use App\Enums\RequestStatus;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Models\AttendanceCorrection;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Notifications\TelegramReporter;
use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * One approval flow for leave, missed attendance and overtime: the head of
 * the requester's department decides (walking up the structure when the
 * requester is the head), admins can always decide, and both sides are
 * notified in the app and by push.
 */
class ApprovalWorkflow
{
    public function __construct(private TelegramReporter $telegram) {}

    public function approverFor(User $requester): ?User
    {
        // The nearest unit head, or failing that a supervisor of the unit, going up the tree.
        $department = $requester->department;
        while ($department !== null) {
            $head = $department->head_user_id !== null && $department->head_user_id !== $requester->id ? $department->head : null;
            if ($head !== null && $head->status === 'active') {
                return $head;
            }
            $supervisor = $this->supervisorsOf($department->id, $requester)->first();
            if ($supervisor !== null) {
                return $supervisor;
            }
            $department = $department->parent;
        }

        return User::query()->active()->where('role', Role::Admin)->whereKeyNot($requester->id)->orderBy('id')->first();
    }

    /**
     * Active supervisors who belong to the unit and may approve, other than the requester.
     *
     * @return Collection<int, User>
     */
    private function supervisorsOf(int $departmentId, User $requester): Collection
    {
        return User::query()->active()->where('role', Role::Supervisor)->where('department_id', $departmentId)
            ->whereKeyNot($requester->id)->orderBy('id')->get()
            ->filter(fn (User $u) => $u->hasPermission(Permission::RequestsApprove))->values();
    }

    public function canDecide(User $actor, User $requester): bool
    {
        if ($actor->id === $requester->id) {
            return false;
        }

        return $actor->isAdmin() || ($actor->hasPermission(Permission::RequestsApprove) && $actor->manages($requester));
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function submitted(Model $request, User $requester, string $kind, Closure|string $summary, array $data = []): void
    {
        // The approver, and every supervisor of the requester's unit: any of them may decide.
        $approver = $request->approver_id ? User::query()->find($request->approver_id) : null;
        $recipients = collect([$approver])->filter()
            ->merge($requester->department_id ? $this->supervisorsOf($requester->department_id, $requester) : [])
            ->unique('id');
        foreach ($recipients as $recipient) {
            $recipient->notify(new AppNotification(
                "{$kind}.submitted",
                ':name · :summary',
                'Waiting for your approval',
                ['screen' => 'approvals', 'request_type' => $kind, 'request_id' => $request->getKey()] + $data,
                replace: ['name' => $requester->name, 'summary' => $summary],
            ));
        }
        $this->telegram->message('request', "📝 {$requester->name} requested ".value($summary));
    }

    /**
     * HR: the company's admins (other than the requester).
     *
     * @return Collection<int, User>
     */
    public function hrStaff(User $requester): Collection
    {
        return User::query()->active()->where('role', Role::Admin)->whereKeyNot($requester->id)->orderBy('id')->get();
    }

    /**
     * Tells HR a request waits for them (sent directly, or after the head approved).
     *
     * @param  array<string, mixed>  $data
     */
    public function sentToHr(Model $request, User $requester, string $kind, Closure|string $summary, ?User $head = null, array $data = []): void
    {
        foreach ($this->hrStaff($requester) as $recipient) {
            $recipient->notify(new AppNotification(
                "{$kind}.submitted",
                ':name · :summary',
                $head ? 'Approved by :head · waiting for HR approval' : 'Waiting for HR approval',
                ['screen' => 'approvals', 'request_type' => $kind, 'request_id' => $request->getKey()] + $data,
                replace: ['name' => $requester->name, 'summary' => $summary, 'head' => (string) $head?->name],
            ));
        }
        if ($head === null) {
            $this->telegram->message('request', "📝 {$requester->name} requested ".value($summary).' (HR)');
        }
    }

    /**
     * Route "head then HR": the head approves, and the request goes on to HR.
     */
    public function passToHr(Model $request, User $head, ?string $note, string $kind, Closure|string $summary): Model
    {
        $requester = User::query()->findOrFail($request->user_id);
        if (! $this->canDecide($head, $requester)) {
            throw new ApiException('FORBIDDEN', 'You cannot decide on this request.', 403);
        }
        DB::connection('tenant')->transaction(function () use ($request, $head, $note) {
            $locked = $request->newQuery()->whereKey($request->getKey())->lockForUpdate()->firstOrFail();
            if ($locked->status !== RequestStatus::Pending || in_array($locked->stage, ['hr', 'substitute'], true)) {
                throw new ApiException('NOT_PENDING', 'This request has already been decided.', 409);
            }
            $request->forceFill(['stage' => 'hr', 'head_approved_by' => $head->id, 'head_approved_at' => now(), 'head_note' => $note])->save();
        });

        $this->clearWaitingAlerts($kind, $request);
        $this->sentToHr($request, $requester, $kind, $summary, $head);
        $requester->notify(new AppNotification(
            "{$kind}.head_approved",
            ':summary approved by :name',
            'Waiting for HR approval',
            ['screen' => 'requests', 'request_type' => $kind, 'request_id' => $request->getKey(), 'status' => 'pending'],
            replace: ['summary' => fn () => ucfirst(value($summary)), 'name' => $head->name],
        ));
        $this->telegram->message('request', "☑️ {$head->name} approved {$requester->name}'s ".value($summary).' · waiting for HR');

        return $request->refresh();
    }

    /**
     * Approves or rejects a pending request; `$onApprove` runs in the same transaction.
     *
     * @param  callable(Model): void|null  $onApprove
     */
    public function decide(Model $request, User $actor, bool $approve, ?string $note, string $kind, Closure|string $summary, ?callable $onApprove = null): Model
    {
        $requester = User::query()->findOrFail($request->user_id);
        if (! $this->canDecide($actor, $requester)) {
            throw new ApiException('FORBIDDEN', 'You cannot decide on this request.', 403);
        }

        DB::connection('tenant')->transaction(function () use ($request, $actor, $approve, $note, $onApprove) {
            $locked = $request->newQuery()->whereKey($request->getKey())->lockForUpdate()->firstOrFail();
            if ($locked->status === RequestStatus::Pending && $locked->getAttribute('stage') === 'substitute') {
                throw new ApiException('WAITING_FOR_SUBSTITUTE', 'This request is waiting for the substitute to accept.', 409);
            }
            if ($locked->status === RequestStatus::Pending && $locked->getAttribute('stage') === 'hr' && ! $actor->isAdmin()) {
                throw new ApiException('WAITING_FOR_HR', 'This request is waiting for HR approval.', 403);
            }
            if ($locked->status !== RequestStatus::Pending) {
                // Supervisor and HR can both see a request: whoever was second learns who decided it.
                $by = $locked->decided_by ? User::query()->whereKey($locked->decided_by)->value('name') : null;
                throw match (true) {
                    $locked->status === RequestStatus::Cancelled => new ApiException('NOT_PENDING', 'This request was withdrawn.', 409),
                    $by === null => new ApiException('NOT_PENDING', 'This request has already been decided.', 409),
                    $locked->status === RequestStatus::Approved => new ApiException('NOT_PENDING', ':name already approved this request.', 409, ['name' => $by]),
                    default => new ApiException('NOT_PENDING', ':name already rejected this request.', 409, ['name' => $by]),
                };
            }
            $request->forceFill([
                'status' => $approve ? RequestStatus::Approved : RequestStatus::Rejected,
                'decided_by' => $actor->id,
                'decided_at' => now(),
                'response_note' => $note,
            ])->save();
            if ($approve && $onApprove !== null) {
                $onApprove($request);
            }
        });

        $this->clearWaitingAlerts($kind, $request);

        $verb = $approve ? 'approved' : 'rejected';
        $requester->notify(new AppNotification(
            "{$kind}.{$verb}",
            $approve ? ':summary approved' : ':summary rejected',
            $note ? ':name: :note' : 'By :name',
            ['screen' => 'requests', 'request_type' => $kind, 'request_id' => $request->getKey(), 'status' => $verb],
            replace: ['summary' => fn () => ucfirst(value($summary)), 'name' => $actor->name, 'note' => (string) $note],
        ));
        $this->telegram->message('request', ($approve ? '✅ ' : '❌ ')."{$actor->name} {$verb} {$requester->name}'s ".value($summary));

        return $request->refresh();
    }

    /**
     * Once a request is decided or withdrawn, the "waiting for your approval"
     * alerts sent to its approvers are out of date, so they are removed.
     */
    public static function kindOf(Model $request): string
    {
        return match (true) {
            $request instanceof LeaveRequest => 'leave',
            $request instanceof AttendanceCorrection => 'correction',
            default => 'overtime',
        };
    }

    public function clearWaitingAlerts(string $kind, Model $request): void
    {
        DB::connection('tenant')->table('notifications')
            ->where('data->kind', "{$kind}.submitted")
            ->where('data->request_id', $request->getKey())
            ->delete();
    }

    /**
     * The requester withdraws a pending request.
     */
    public function cancel(Model $request, User $actor): Model
    {
        if ($request->user_id !== $actor->id && ! $actor->isAdmin()) {
            throw new ApiException('FORBIDDEN', 'You can only cancel your own requests.', 403);
        }
        if ($request->status !== RequestStatus::Pending) {
            throw new ApiException('NOT_PENDING', 'Only pending requests can be cancelled.', 409);
        }
        $request->forceFill(['status' => RequestStatus::Cancelled, 'decided_by' => $actor->id, 'decided_at' => now()])->save();
        $this->clearWaitingAlerts(self::kindOf($request), $request);

        return $request;
    }
}
