<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A one-time "forgot password" code; only its hash is stored.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'code_hash', 'expires_at', 'attempts', 'used_at'])]
class PasswordResetCode extends Model
{
    public const UPDATED_AT = null;

    /** Wrong tries allowed before the code stops working. */
    public const MAX_ATTEMPTS = 5;

    /** Minutes a code stays valid. */
    public const LIFETIME = 15;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'used_at' => 'datetime',
        ];
    }
}
