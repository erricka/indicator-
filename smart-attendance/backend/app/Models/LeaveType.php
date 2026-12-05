<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A kind of leave with its yearly entitlement (e.g. Annual 18 days).
 */
#[Connection('tenant')]
#[Fillable(['name', 'code', 'days_per_year', 'is_paid', 'requires_attachment', 'min_service_months', 'color', 'active', 'position'])]
class LeaveType extends Model
{
    use Audited;

    public function auditName(): string
    {
        return 'leave_type';
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'days_per_year' => 'float',
            'is_paid' => 'boolean',
            'requires_attachment' => 'boolean',
            'min_service_months' => 'integer',
            'active' => 'boolean',
        ];
    }
}
