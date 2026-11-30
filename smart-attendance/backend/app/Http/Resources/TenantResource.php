<?php

namespace App\Http\Resources;

use App\Models\Tenant;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Tenant
 */
class TenantResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'code' => $this->code,
            'status' => $this->status,
            'timezone' => $this->timezone,
            'country_code' => $this->country_code,
            'contact_name' => $this->contact_name,
            'contact_email' => $this->contact_email,
            'plan' => $this->plan,
            'max_employees' => $this->max_employees,
            'max_admins' => $this->max_admins,
            'expires_at' => $this->expires_at?->toDateString(),
            'expired' => $this->isExpired(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
