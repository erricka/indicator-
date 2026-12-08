<?php

namespace App\Http\Resources;

use App\Models\User;
use App\Services\FileStore;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin User
 */
class UserResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'employee_code' => $this->employee_code,
            'name' => $this->name,
            'email' => $this->email,
            'phone' => $this->phone,
            'role' => $this->role->value,
            'permissions' => array_map(fn ($p) => $p->value, $this->role->permissions()),
            'department' => $this->whenLoaded('department', fn () => $this->department ? ['id' => $this->department->id, 'name' => $this->department->name] : null),
            'department_id' => $this->department_id,
            'position' => $this->position,
            'shift_id' => $this->shift_id,
            'hire_date' => $this->hire_date?->toDateString(),
            'status' => $this->status,
            'language' => $this->language,
            'attendance_rules' => (object) ($this->attendance_rules ?? []),
            'location_ids' => $this->whenLoaded('locations', fn () => $this->locations->pluck('id')),
            'avatar_url' => app(FileStore::class)->publicUrl($this->avatar_path),
            'must_change_password' => $this->must_change_password && ! $this->resource->signsInWithQrOnly(),
            'last_login_at' => $this->last_login_at?->toIso8601String(),
        ];
    }
}
