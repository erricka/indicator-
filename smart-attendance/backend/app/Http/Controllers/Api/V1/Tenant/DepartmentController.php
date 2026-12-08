<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Role;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Department;
use App\Models\DepartmentShift;
use App\Models\ShiftVersion;
use App\Services\AuditTrail;
use App\Services\TenantSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The company structure each customer builds for itself.
 */
class DepartmentController extends Controller
{
    public function index(): JsonResponse
    {
        $departments = Department::query()->with('head:id,name,employee_code')->withCount('members')->orderBy('name')->get();

        return response()->json(['data' => $departments->map(fn (Department $d) => [
            'id' => $d->id, 'name' => $d->name, 'code' => $d->code, 'kind' => $d->kind, 'parent_id' => $d->parent_id,
            'head' => $d->head ? ['id' => $d->head->id, 'name' => $d->head->name, 'employee_code' => $d->head->employee_code] : null,
            'default_shift_id' => $d->default_shift_id, 'members_count' => $d->members_count,
            'location_ids' => $d->locations()->pluck('locations.id'),
        ])]);
    }

    public function store(Request $request): JsonResponse
    {
        $department = Department::query()->create(collect($this->validated($request))->except('effective_from')->all());
        // A new unit has no past: its default shift applies from the beginning.
        DepartmentShift::query()->create(['department_id' => $department->id, 'shift_id' => $department->default_shift_id, 'effective_from' => ShiftVersion::SINCE, 'changed_by' => $request->user()->id]);
        $this->syncSites($department, $request->input('location_ids', []));

        return response()->json(['data' => $department], 201);
    }

    public function update(Request $request, Department $department): JsonResponse
    {
        $data = $this->validated($request, $department);
        if (isset($data['parent_id']) && in_array($data['parent_id'], Department::descendantIdsOf([$department->id]), true)) {
            throw new ApiException('INVALID_PARENT', 'A unit cannot be moved under itself.');
        }
        $effective = $data['effective_from'] ?? now(app(TenantSettings::class)->timezone())->toDateString();
        unset($data['effective_from']);
        $shiftBefore = $department->default_shift_id;
        $department->update($data);
        if (array_key_exists('default_shift_id', $data) && $shiftBefore !== $department->default_shift_id) {
            // First dated change: keep the unit's shift until now as its opening entry.
            DepartmentShift::query()->firstOrCreate(['department_id' => $department->id, 'effective_from' => ShiftVersion::SINCE], ['shift_id' => $shiftBefore]);
            // From that date on, people in the unit without their own shift work the new one; earlier days keep the old.
            DepartmentShift::query()->updateOrCreate(
                ['department_id' => $department->id, 'effective_from' => $effective],
                ['shift_id' => $department->default_shift_id, 'changed_by' => $request->user()->id],
            );
        }
        if ($request->has('location_ids')) {
            $this->syncSites($department, $request->input('location_ids', []));
        }

        return response()->json(['data' => $department]);
    }

    /**
     * Sets the unit's sites and logs the change.
     *
     * @param  array<int, mixed>  $ids
     */
    private function syncSites(Department $department, array $ids): void
    {
        $before = $department->locations()->pluck('locations.id')->sort()->values()->all();
        $department->locations()->sync($ids);
        $after = $department->locations()->pluck('locations.id')->sort()->values()->all();
        if ($before !== $after) {
            app(AuditTrail::class)->record('department.sites_changed', $department, ['location_ids' => $before], ['location_ids' => $after]);
        }
    }

    public function destroy(Department $department): JsonResponse
    {
        if ($department->members()->exists() || $department->children()->exists()) {
            throw new ApiException('NOT_EMPTY', 'Move its people and sub-units first.', 409);
        }
        $department->delete();

        return response()->json(null, 204);
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, ?Department $department = null): array
    {
        $required = $department ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$required, 'string', 'max:150'],
            'code' => ['nullable', 'string', 'max:40', Rule::unique('tenant.departments', 'code')->ignore($department?->id)],
            'kind' => ['nullable', 'string', 'max:30'],
            'parent_id' => ['nullable', 'integer', Rule::exists('tenant.departments', 'id')],
            // The head approves requests, so they must be someone who can: a supervisor or an admin.
            'head_user_id' => ['nullable', 'integer', Rule::exists('tenant.users', 'id')->whereIn('role', [Role::Supervisor->value, Role::Admin->value])->where('status', 'active')->whereNull('deleted_at')],
            'default_shift_id' => ['nullable', 'integer', Rule::exists('tenant.shifts', 'id')],
            'effective_from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'location_ids' => ['sometimes', 'array'],
            'location_ids.*' => ['integer', Rule::exists('tenant.locations', 'id')],
        ], [
            'head_user_id.exists' => __('The head of a unit must be an active supervisor or admin. Make them a supervisor first.'),
        ]);
    }
}
