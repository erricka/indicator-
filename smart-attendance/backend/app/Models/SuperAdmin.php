<?php

namespace App\Models;

use App\Enums\PlatformPermission;
use App\Enums\PlatformRole;
use Illuminate\Database\Eloquent\Attributes\Connection;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Foundation\Auth\User as Authenticatable;

/**
 * Owner portal user: the platform owner, or a sub-admin who looks after some companies
 * with only the permissions the owner gave them. Lives in the central database.
 */
#[Connection('central')]
#[Fillable(['name', 'email', 'password', 'role', 'permissions', 'all_tenants', 'status', 'created_by'])]
#[Hidden(['password'])]
class SuperAdmin extends Authenticatable
{
    public const STATUS_ACTIVE = 'active';

    public const STATUS_INACTIVE = 'inactive';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'last_login_at' => 'datetime',
            'role' => PlatformRole::class,
            'permissions' => 'array',
            'all_tenants' => 'boolean',
        ];
    }

    /**
     * The companies a sub-admin looks after (owners and "all companies" sub-admins see every one).
     *
     * @return BelongsToMany<Tenant, $this>
     */
    public function tenants(): BelongsToMany
    {
        return $this->belongsToMany(Tenant::class, 'super_admin_tenant');
    }

    public function isOwner(): bool
    {
        return $this->role === PlatformRole::Owner;
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    public function hasPlatformPermission(PlatformPermission $permission): bool
    {
        if ($this->isOwner()) {
            return true;
        }

        return $permission !== PlatformPermission::UsersManage && in_array($permission->value, $this->permissions ?? [], true);
    }

    /**
     * @return list<string>
     */
    public function platformPermissions(): array
    {
        return array_values(array_map(fn (PlatformPermission $p) => $p->value, array_filter(PlatformPermission::cases(), fn (PlatformPermission $p) => $this->hasPlatformPermission($p))));
    }

    public function seesAllTenants(): bool
    {
        return $this->isOwner() || $this->all_tenants;
    }

    public function canAccessTenant(Tenant $tenant): bool
    {
        return $this->seesAllTenants() || $this->tenants()->whereKey($tenant->getKey())->exists();
    }

    /**
     * Limits a company query to the ones this person looks after.
     *
     * @param  Builder<Tenant>  $query
     * @return Builder<Tenant>
     */
    public function limitTenants(Builder $query): Builder
    {
        return $this->seesAllTenants() ? $query : $query->whereIn('id', $this->tenants()->select('tenants.id'));
    }

    /**
     * @return list<string>|null Null when every company is visible.
     */
    public function tenantIds(): ?array
    {
        return $this->seesAllTenants() ? null : $this->tenants()->pluck('tenants.id')->all();
    }
}
