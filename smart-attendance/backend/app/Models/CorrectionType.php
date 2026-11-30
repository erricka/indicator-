<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * Reason category for a missed-attendance request (e.g. forgot to punch, off-site work).
 */
#[Connection('tenant')]
#[Fillable(['name', 'code', 'requires_attachment', 'active'])]
class CorrectionType extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'requires_attachment' => 'boolean',
            'active' => 'boolean',
        ];
    }
}
