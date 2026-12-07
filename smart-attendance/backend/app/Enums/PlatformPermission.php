<?php

namespace App\Enums;

/**
 * What a sub-admin may be allowed to do in the owner portal. Owners may do all of it,
 * and managing the portal's users is for owners only.
 */
enum PlatformPermission: string
{
    /** See the companies they look after. */
    case TenantsView = 'tenants.view';
    /** Create companies (each one they create is theirs to look after). */
    case TenantsCreate = 'tenants.create';
    /** Edit, suspend and reactivate their companies. */
    case TenantsUpdate = 'tenants.update';
    /** Reset the passwords of their companies' HR admins. */
    case TenantsAdminPasswords = 'tenants.admin_passwords';
    /** Wipe their companies' data. */
    case TenantsResetData = 'tenants.reset_data';
    /** Read the portal's activity log for their companies. */
    case AuditView = 'audit.view';
    /** See monitoring for their companies. */
    case MonitoringView = 'monitoring.view';
    /** Add, change and switch off portal users. Owners only; never granted to a sub-admin. */
    case UsersManage = 'users.manage';

    /**
     * What an owner can give a sub-admin.
     *
     * @return list<self>
     */
    public static function grantable(): array
    {
        return array_values(array_filter(self::cases(), fn (self $p) => $p !== self::UsersManage));
    }

    /**
     * What a new sub-admin starts with.
     *
     * @return list<self>
     */
    public static function defaults(): array
    {
        return [self::TenantsView, self::TenantsCreate];
    }
}
