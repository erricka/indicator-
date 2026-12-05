<?php

namespace App\Http\Requests\Auth;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * OAuth2 token request: grant_type=password (company + username + password)
 * or grant_type=refresh_token. Leave `company` empty to sign in as a super admin.
 */
class TokenRequest extends FormRequest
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
            'grant_type' => ['required', Rule::in(['password', 'refresh_token'])],
            'company' => ['nullable', 'string', 'max:40'],
            'username' => ['required_if:grant_type,password', 'nullable', 'string', 'max:255'],
            'password' => ['required_if:grant_type,password', 'nullable', 'string', 'max:255'],
            'refresh_token' => ['required_if:grant_type,refresh_token', 'nullable', 'string', 'max:200'],
            'client' => ['nullable', Rule::in(['web', 'mobile'])],
        ];
    }
}
