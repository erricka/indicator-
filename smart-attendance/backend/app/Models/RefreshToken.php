<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * Hashed, rotating refresh token. Stored in the tenant database for staff and
 * in the central database for super admins (pick the connection with `on()`).
 */
#[Fillable(['user_id', 'token_hash', 'family_id', 'expires_at', 'revoked_at', 'client', 'ip', 'user_agent', 'device_hash', 'device'])]
class RefreshToken extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'revoked_at' => 'datetime',
        ];
    }
}
