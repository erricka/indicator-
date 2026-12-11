<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A person's sign-in QR code. Only a random value is stored; the code itself
 * is derived from it with the app key, so the table alone cannot sign anyone in.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'nonce', 'expires_at'])]
class SignInInvite extends Model
{
    protected function casts(): array
    {
        return ['expires_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
