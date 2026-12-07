<?php

namespace App\Http\Requests\Tenant;

use App\Enums\Role;
use App\Support\PhoneNumber;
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

    protected function prepareForValidation(): void
    {
        if ($this->has('phone')) {
            $this->merge(['phone' => PhoneNumber::normalize($this->input('phone'))]);
        }
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'phone.required' => __('Enter the staff member\'s phone number. Their first sign-in on a phone needs it.'),
            'phone.regex' => __('Enter a valid phone number, e.g. 012 345 678.'),
            'phone.unique' => __('This phone number is already on another staff member\'s profile.'),
        ];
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
            // Required: the phone app's first sign-in on a phone texts a code to this number.
            'phone' => [$required, 'string', 'max:40', 'regex:/^\+[0-9]{8,15}$/', Rule::unique('tenant.users', 'phone')->ignore($id)->where('status', 'active')->whereNull('deleted_at')],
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
