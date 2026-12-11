<?php

namespace App\Tenancy;

use App\Enums\Role;
use App\Models\Tenant;
use App\Models\User;
use App\Services\FileStore;
use App\Services\WorkCalendar;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Wipes a company's data, for the platform owner (e.g. after a trial or a test run).
 *
 * - "attendance": punches, missed-punch / leave / overtime requests, notifications and
 *   leave balances (they start again from the full entitlement). People, units, sites,
 *   shifts, holidays, settings and the change history stay.
 * - "everything": back to a brand-new company. Only the admin accounts are kept (same
 *   ID, sign-in and password); everything else, including employees, is deleted and the
 *   default set-up (standard shift, leave types, Head Office) is created again.
 *
 * Uploaded files of the company (selfies, attachments, exports and, for "everything",
 * the photos of deleted people) are removed from storage too.
 */
class TenantDataReset
{
    public const SCOPES = ['attendance', 'everything'];

    /** Attendance records, children before the rows they point at. */
    private const ATTENDANCE_TABLES = [
        'leave_balance_transactions', 'leave_requests', 'leave_balances',
        'attendance_corrections', 'attendance_audits', 'attendance_punches',
        'overtime_requests', 'notifications',
    ];

    /** The rest of a company's set-up, children before parents (users are handled apart). */
    private const SETUP_TABLES = [
        'employment_history', 'audit_logs', 'schedule_overrides', 'device_tokens', 'refresh_tokens', 'password_reset_codes',
        'location_user', 'department_location', 'department_shift_history', 'shift_versions', 'shift_timetable',
        'locations', 'holidays', 'settings', 'correction_types', 'leave_types',
    ];

    public function __construct(private TenantManager $tenancy, private TenantProvisioner $provisioner, private FileStore $files) {}

    /**
     * @return array<string, int> rows deleted per table
     */
    public function reset(Tenant $tenant, string $scope): array
    {
        $this->tenancy->initialize($tenant);
        $db = DB::connection('tenant');
        $removedPhotos = [];

        $counts = $db->transaction(function () use ($db, $scope, &$removedPhotos) {
            $counts = [];
            foreach (self::ATTENDANCE_TABLES as $table) {
                $counts[$table] = $db->table($table)->delete();
            }
            if ($scope !== 'everything') {
                return $counts;
            }

            foreach (self::SETUP_TABLES as $table) {
                $counts[$table] = $db->table($table)->delete();
            }
            $others = $db->table('users')->where('role', '!=', Role::Admin->value);
            $removedPhotos = (clone $others)->whereNotNull('avatar_path')->pluck('avatar_path')->all();
            $counts['users'] = $others->delete();
            // Admins stay, detached from the units and shifts about to go.
            $db->table('users')->update(['department_id' => null, 'shift_id' => null, 'attendance_rules' => '{}']);
            $db->table('departments')->update(['parent_id' => null, 'head_user_id' => null, 'default_shift_id' => null]);
            $counts['departments'] = $db->table('departments')->delete();
            $counts['shifts'] = $db->table('shifts')->delete();
            $counts['timetables'] = $db->table('timetables')->delete();

            $headOffice = $this->provisioner->seedDefaults();
            $db->table('users')->update(['department_id' => $headOffice->id]);
            $firstAdmin = User::query()->where('role', Role::Admin)->orderBy('id')->value('id');
            $headOffice->forceFill(['head_user_id' => $firstAdmin])->save();

            return $counts;
        });

        $this->removeFiles($tenant, $scope, $removedPhotos);
        WorkCalendar::changed();
        Cache::forget("tenant:{$tenant->id}");

        return $counts;
    }

    /**
     * @param  list<string>  $photos
     */
    private function removeFiles(Tenant $tenant, string $scope, array $photos): void
    {
        $folders = ['selfies', 'leave-attachments', 'correction-attachments'];
        if ($scope === 'everything') {
            $folders[] = 'exports';
        }
        foreach ($folders as $folder) {
            $this->files->disk()->deleteDirectory("{$folder}/{$tenant->code}");
        }
        if ($photos !== []) {
            $this->files->publicDisk()->delete($photos);
        }
    }
}
