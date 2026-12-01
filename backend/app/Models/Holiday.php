<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A public (government) or company holiday; excluded from working days.
 */
#[Connection('tenant')]
#[Fillable(['date', 'name', 'local_name', 'type', 'source'])]
class Holiday extends Model
{
    use Audited;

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
        ];
    }
}
