<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * One successful sign-in: the IP address it came from and whether the device
 * was a phone or a computer.
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'client', 'device', 'ip', 'user_agent', 'created_at'])]
class SignIn extends Model
{
    public const UPDATED_AT = null;
}
