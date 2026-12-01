<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * Company-wide settings (weekend days, check-in verification, leave reset…).
 * Read through App\Services\TenantSettings.
 */
#[Connection('tenant')]
#[Fillable(['key', 'value'])]
class Setting extends Model
{
    use Audited;

    public function auditName(): string
    {
        return 'setting';
    }

    public function auditLabel(): ?string
    {
        return $this->key;
    }

    /**
     * Tokens (e.g. the Telegram bot token) never reach the log.
     *
     * @return list<string>
     */
    public function auditMasked(): array
    {
        return str_contains((string) $this->key, 'token') ? ['value'] : [];
    }

    protected $primaryKey = 'key';

    public $incrementing = false;

    protected $keyType = 'string';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['value' => 'json'];
    }
}
