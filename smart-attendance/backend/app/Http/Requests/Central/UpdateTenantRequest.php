<?php

namespace App\Http\Requests\Central;

use Illuminate\Foundation\Http\FormRequest;

class UpdateTenantRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * The company code and database name never change after creation.
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'string', 'max:150'],
            'timezone' => ['sometimes', 'timezone:all'],
            'country_code' => ['sometimes', 'string', 'size:2'],
            'contact_name' => ['sometimes', 'nullable', 'string', 'max:150'],
            'contact_email' => ['sometimes', 'nullable', 'email', 'max:255'],
            'plan' => ['sometimes', 'nullable', 'string', 'max:40'],
            'expires_at' => ['sometimes', 'nullable', 'date'],
            'max_admins' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:20'],
            'max_employees' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }
}
