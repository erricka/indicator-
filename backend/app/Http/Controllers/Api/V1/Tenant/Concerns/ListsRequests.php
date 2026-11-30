<?php

namespace App\Http\Controllers\Api\V1\Tenant\Concerns;

use App\Enums\RequestStatus;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/**
 * Shared listing for leave, missed-attendance and overtime requests.
 * scope=mine (default) · approvals (waiting for me) · team (people I manage).
 */
trait ListsRequests
{
    /**
     * @param  Builder<Model>  $query
     * @return Builder<Model>
     */
    protected function scoped(Builder $query, Request $request): Builder
    {
        /** @var User $actor */
        $actor = $request->user();
        $scope = $request->string('scope', 'mine')->toString();

        match ($scope) {
            'approvals' => $actor->isAdmin()
                ? $query->where('status', RequestStatus::Pending)
                : $query->where('status', RequestStatus::Pending)->where(fn ($q) => $q->where('approver_id', $actor->id)
                    ->orWhereIn('user_id', User::query()->whereIn('department_id', $actor->managedDepartmentIds())->whereKeyNot($actor->id)->select('id'))),
            'team' => $actor->isAdmin()
                ? $query
                : $query->whereIn('user_id', User::query()->whereIn('department_id', $actor->managedDepartmentIds())->select('id')),
            default => $query->where('user_id', $actor->id),
        };

        return $query
            ->when($request->string('status')->toString(), fn ($q, $s) => $q->whereIn('status', explode(',', $s)))
            ->when($request->integer('user_id'), fn ($q, $id) => $q->where('user_id', $id))
            ->with(['user:id,name,employee_code,department_id,position', 'approver:id,name', 'decider:id,name'])
            ->latest('id');
    }

    /**
     * @return array<string, mixed>
     */
    protected function people(object $r): array
    {
        return [
            'user' => $r->user ? ['id' => $r->user->id, 'name' => $r->user->name, 'employee_code' => $r->user->employee_code, 'position' => $r->user->position] : null,
            'approver' => $r->approver ? ['id' => $r->approver->id, 'name' => $r->approver->name] : null,
            'decided_by' => $r->decider ? ['id' => $r->decider->id, 'name' => $r->decider->name] : null,
            'status' => $r->status->value,
            'decided_at' => $r->decided_at?->toIso8601String(),
            'response_note' => $r->response_note,
            'created_at' => $r->created_at?->toIso8601String(),
        ];
    }
}
