<?php

namespace App\Services;

use App\Enums\Permission;
use App\Enums\RequestStatus;
use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Notifications\TelegramReporter;
use Closure;
use Illuminate\Database\Eloquent\Model;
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
        $head = $requester->department?->approverFor($requester);
        if ($head !== null && $head->status === 'active') {
            return $head;
        }

        return User::query()->active()->where('role', Role::Admin)->whereKeyNot($requester->id)->orderBy('id')->first();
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
        $approver = $request->approver_id ? User::query()->find($request->approver_id) : null;
        $approver?->notify(new AppNotification(
            "{$kind}.submitted",
            ':name · :summary',
            'Waiting for your approval',
            ['screen' => 'approvals', 'request_type' => $kind, 'request_id' => $request->getKey()] + $data,
            replace: ['name' => $requester->name, 'summary' => $summary],
        ));
        $this->telegram->message('request', "📝 {$requester->name} requested ".value($summary));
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
            if ($locked->status !== RequestStatus::Pending) {
                throw new ApiException('NOT_PENDING', 'This request has already been decided.', 409);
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

        return $request;
    }
}
