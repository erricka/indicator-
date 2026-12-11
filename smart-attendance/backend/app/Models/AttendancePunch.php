<?php

namespace App\Models;

use App\Enums\PunchType;
use App\Enums\WorkMode;
use App\Models\Concerns\StoresTimesInUtc;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One clock-in or clock-out with the evidence used to accept it (GPS, IP, QR, selfie).
 */
#[Connection('tenant')]
#[Fillable(['user_id', 'work_date', 'timetable_id', 'type', 'punched_at', 'status', 'offset_minutes', 'mode', 'source', 'verified_by', 'latitude', 'longitude', 'accuracy', 'mocked', 'ip', 'device', 'location_id', 'distance_meters', 'selfie_path', 'note', 'created_by'])]
class AttendancePunch extends Model
{
    use StoresTimesInUtc;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'work_date' => 'date',
            'punched_at' => 'datetime',
            'type' => PunchType::class,
            'mode' => WorkMode::class,
            'latitude' => 'float',
            'longitude' => 'float',
            'accuracy' => 'float',
            'mocked' => 'boolean',
            'offset_minutes' => 'integer',
            'distance_meters' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function timetable(): BelongsTo
    {
        return $this->belongsTo(Timetable::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class);
    }
}
