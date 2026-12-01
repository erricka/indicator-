<?php

namespace App\Http\Requests\Tenant;

use App\Enums\Role;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Enum;
use Illuminate\Validation\Rules\Password;

class SaveEmployeeRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $id = $this->route('employee')?->id;
        $required = $id ? 'sometimes' : 'required';

        return [
            'employee_code' => [$required, 'string', 'max:40', Rule::unique('tenant.users', 'employee_code')->ignore($id)],
            'name' => [$required, 'string', 'max:150'],
            'email' => ['nullable', 'email', 'max:255', Rule::unique('tenant.users', 'email')->ignore($id)],
            'phone' => ['nullable', 'string', 'max:40'],
            'password' => [$id ? 'nullable' : 'nullable', 'string', Password::min(8)],
            'role' => ['sometimes', new Enum(Role::class)],
            'department_id' => ['nullable', 'integer', Rule::exists('tenant.departments', 'id')],
            'position' => ['nullable', 'string', 'max:150'],
            'shift_id' => ['nullable', 'integer', Rule::exists('tenant.shifts', 'id')],
            'hire_date' => ['nullable', 'date'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'language' => ['sometimes', Rule::in(['en', 'km'])],
            'attendance_rules' => ['sometimes', 'array'],
            'attendance_rules.allowed_modes' => ['sometimes', 'nullable', 'array'],
            'attendance_rules.allowed_modes.*' => [Rule::in(['office', 'remote', 'field'])],
            'attendance_rules.location_exempt' => ['sometimes', 'boolean'],
            'attendance_rules.require_selfie' => ['sometimes', 'nullable', 'boolean'],
            // When a change of unit, position, role, shift or status took effect, and why (job history).
            'effective_from' => ['nullable', 'date_format:Y-m-d'],
            'change_reason' => ['nullable', 'string', 'max:255'],
            'location_ids' => ['sometimes', 'array'],
            'location_ids.*' => ['integer', Rule::exists('tenant.locations', 'id')],
        ];
    }
}
