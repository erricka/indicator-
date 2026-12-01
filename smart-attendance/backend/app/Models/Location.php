<?php

namespace App\Models;

use App\Models\Concerns\Audited;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * A site where staff may clock in: a GPS area (circle or polygon), office IP ranges and a QR code.
 */
#[Connection('tenant')]
#[Fillable(['name', 'code', 'address', 'kind', 'latitude', 'longitude', 'radius_meters', 'polygon', 'ip_ranges', 'qr_secret', 'active'])]
class Location extends Model
{
    use Audited;

    public function auditName(): string
    {
        return 'site';
    }

    /**
     * @return list<string>
     */
    public function auditMasked(): array
    {
        return ['qr_secret'];
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'latitude' => 'float',
            'longitude' => 'float',
            'radius_meters' => 'integer',
            'polygon' => 'array',
            'ip_ranges' => 'array',
            'active' => 'boolean',
        ];
    }

    protected $hidden = ['qr_secret'];

    /**
     * Text encoded in the QR poster for this site. Regenerating `qr_secret`
     * invalidates old posters.
     */
    public function qrPayload(): ?string
    {
        if ($this->qr_secret === null) {
            return null;
        }

        return 'khatt:'.$this->id.':'.substr(hash_hmac('sha256', 'location:'.$this->id, $this->qr_secret), 0, 24);
    }

    public function departments(): BelongsToMany
    {
        return $this->belongsToMany(Department::class);
    }
}
