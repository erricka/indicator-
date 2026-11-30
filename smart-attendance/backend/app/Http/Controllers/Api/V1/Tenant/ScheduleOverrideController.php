<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ScheduleOverride;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The roster: days off, make-up work days and shift changes for a person or a
 * whole department over a date range.
 */
class ScheduleOverrideController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $actor = $request->user();
        $from = $request->date('from') ?? now()->startOfMonth();
        $to = $request->date('to') ?? now()->endOfMonth();
        $scope = $actor->isAdmin() ? null : $actor->managedDepartmentIds();

        $rows = ScheduleOverride::query()->with(['user:id,name,employee_code', 'department:id,name', 'shift:id,name'])
            ->whereDate('start_date', '<=', $to)->whereDate('end_date', '>=', $from)
            ->when($scope !== null, fn ($q) => $q->where(fn ($w) => $w->whereIn('department_id', $scope)->orWhereIn('user_id', User::query()->whereIn('department_id', $scope)->select('id'))))
            ->orderBy('start_date')->get();

        return response()->json(['data' => $rows]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['nullable', 'required_without:department_id', 'integer', Rule::exists('tenant.users', 'id')],
            'department_id' => ['nullable', 'required_without:user_id', 'integer', Rule::exists('tenant.departments', 'id')],
            'start_date' => ['required', 'date'],
            'end_date' => ['required', 'date', 'after_or_equal:start_date'],
            'kind' => ['required', Rule::in(['day_off', 'work_day', 'shift'])],
            'shift_id' => ['nullable', 'required_if:kind,shift', 'integer', Rule::exists('tenant.shifts', 'id')],
            'note' => ['nullable', 'string', 'max:255'],
        ]);
        $actor = $request->user();
        if (! $actor->isAdmin()) {
            $allowed = isset($data['user_id'])
                ? $actor->manages(User::query()->findOrFail($data['user_id']))
                : in_array((int) $data['department_id'], $actor->managedDepartmentIds(), true);
            if (! $allowed) {
                throw new ApiException('FORBIDDEN', 'You can only change the roster of your own team.', 403);
            }
        }

        return response()->json(['data' => ScheduleOverride::query()->create($data + ['created_by' => $actor->id])], 201);
    }

    public function destroy(Request $request, ScheduleOverride $override): JsonResponse
    {
        $actor = $request->user();
        abort_unless($actor->isAdmin() || ($override->user_id && $actor->manages($override->user)) || in_array($override->department_id, $actor->managedDepartmentIds(), true), 403);
        $override->delete();

        return response()->json(null, 204);
    }
}
