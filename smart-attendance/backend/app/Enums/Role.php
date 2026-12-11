<?php

namespace App\Enums;

/**
 * Roles inside a company (tenant). Platform super admins are a separate model
 * in the central database.
 */
enum Role: string
{
    case Admin = 'admin';
    case Supervisor = 'supervisor';
    case Staff = 'staff';

    /**
     * What each role may do, as specified for the product.
     *
     * @return list<Permission>
     */
    public function permissions(): array
    {
        return match ($this) {
            self::Admin => Permission::cases(),
            self::Supervisor => [
                Permission::ReportsViewDepartment,
                Permission::CheckinControl,
                Permission::StaffCreate,
                Permission::RequestsApprove,
                Permission::AttendanceSelf,
                Permission::ReportsViewSelf,
            ],
            self::Staff => [
                Permission::AttendanceSelf,
                Permission::ReportsViewSelf,
            ],
        };
    }

    public function can(Permission $permission): bool
    {
        return in_array($permission, $this->permissions(), true);
    }
}
