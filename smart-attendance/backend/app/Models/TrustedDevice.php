<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A phone that proved it holds the number on someone's profile (it received
 * the sign-in text). Only a hash of the app's device ID is kept.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'device_hash', 'platform', 'phone', 'verified_at', 'last_used_at'])]
class TrustedDevice extends Model
{
    protected function casts(): array
    {
        return ['verified_at' => 'datetime', 'last_used_at' => 'datetime'];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
