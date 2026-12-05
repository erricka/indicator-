<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use App\Models\Concerns\ShapesCalendar;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A public (government) or company holiday; excluded from working days while active.
 */
#[Connection('tenant')]
#[Fillable(['date', 'name', 'local_name', 'type', 'source', 'active'])]
class Holiday extends Model
{
    use Audited, ShapesCalendar;

    public function auditName(): string
    {
        return 'holiday';
    }

    public function auditLabel(): ?string
    {
        return $this->name.' · '.$this->date?->toDateString();
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'date' => 'date',
            'active' => 'boolean',
        ];
    }
}
