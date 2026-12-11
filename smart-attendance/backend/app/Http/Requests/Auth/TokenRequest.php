<?php

namespace App\Http\Requests\Auth;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * OAuth2 token request: grant_type=password (company + username + password)
 * grant_type=invite (company + username + invite_token, from the sign-in QR code)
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
            'grant_type' => ['required', Rule::in(['password', 'refresh_token', 'invite'])],
            'company' => ['required_if:grant_type,invite', 'nullable', 'string', 'max:40'],
            'username' => ['required_if:grant_type,password,invite', 'nullable', 'string', 'max:255'],
            'password' => ['required_if:grant_type,password', 'nullable', 'string', 'max:255'],
            // grant_type=invite: the one-time code in the sign-in QR code from HR.
            'invite_token' => ['required_if:grant_type,invite', 'nullable', 'string', 'max:64'],
            'refresh_token' => ['required_if:grant_type,refresh_token', 'nullable', 'string', 'max:200'],
            'client' => ['nullable', Rule::in(['web', 'mobile'])],
            // Phone app only: a random ID the app keeps for this phone, and Android's
            // SMS Retriever hash so the sign-in text reaches the app by itself.
            'device_id' => ['nullable', 'string', 'min:16', 'max:100'],
            'platform' => ['nullable', Rule::in(['android', 'ios', 'web'])],
            'app_hash' => ['nullable', 'string', 'regex:/^[A-Za-z0-9+\/]{11}$/'],
        ];
    }
}
