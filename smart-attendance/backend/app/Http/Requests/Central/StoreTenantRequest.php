<?php

namespace App\Http\Requests\Central;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class StoreTenantRequest extends FormRequest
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
        return [
            'name' => ['required', 'string', 'max:150'],
            'code' => ['required', 'string', 'min:3', 'max:30', 'regex:/^[a-z][a-z0-9-]*$/', Rule::unique('central.tenants', 'code')],
            'timezone' => ['nullable', 'timezone:all'],
            'country_code' => ['nullable', 'string', 'size:2'],
            'contact_name' => ['nullable', 'string', 'max:150'],
            'contact_email' => ['nullable', 'email', 'max:255'],
            'plan' => ['nullable', 'string', 'max:40'],
            'expires_at' => ['nullable', 'date'],
            'max_admins' => ['nullable', 'integer', 'min:1', 'max:20'],
            'max_employees' => ['nullable', 'integer', 'min:1'],
            // Admin accounts for the company; omit to create the default three.
            'admins' => ['nullable', 'array', 'max:10'],
            'admins.*.name' => ['nullable', 'string', 'max:150'],
            'admins.*.employee_code' => ['nullable', 'string', 'max:40', 'distinct'],
            'admins.*.email' => ['nullable', 'email', 'max:255', 'distinct'],
            'admins.*.password' => ['nullable', 'string', Password::min(8)],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['code.regex' => 'Use lowercase letters, numbers and dashes, starting with a letter.'];
    }
}
