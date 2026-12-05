<?php

namespace App\Tenancy;

use App\Enums\Role;
use App\Models\CorrectionType;
use App\Models\Department;
use App\Models\LeaveType;
use App\Models\Setting;
use App\Models\Shift;
use App\Models\Tenant;
use App\Models\Timetable;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Creates a company: central record, its own database (auto-created and
 * migrated), sensible defaults and the company's first admin account.
 */
class TenantProvisioner
{
    public function __construct(private TenantDatabase $databases, private TenantManager $tenancy) {}

    /**
     * @param  array{name: string, code: string, timezone?: string, country_code?: string, contact_name?: ?string, contact_email?: ?string, plan?: ?string, max_employees?: ?int, expires_at?: ?string}  $company
     * @param  list<array{name?: ?string, employee_code?: ?string, email?: ?string, password?: ?string}>  $admins
     *                                                                                                             The company's admin accounts; empty → `tenancy.default_admin_count` generated ones.
     * @return array{tenant: Tenant, admins: list<array{user: User, password: ?string}>}
     *                                                                                   `password` is returned once, only when it was generated.
     */
    public function create(array $company, array $admins = []): array
    {
        if ($admins === []) {
            $admins = array_fill(0, (int) config('tenancy.default_admin_count'), []);
        }
        $code = Str::lower($company['code']);
        $database = $this->databases->nameFor($code);

        $tenant = Tenant::query()->create([
            'name' => $company['name'],
            'code' => $code,
            'database' => $database,
            'status' => Tenant::STATUS_PROVISIONING,
            'timezone' => $company['timezone'] ?? 'Asia/Phnom_Penh',
            'country_code' => strtoupper($company['country_code'] ?? 'KH'),
            'contact_name' => $company['contact_name'] ?? null,
            'contact_email' => $company['contact_email'] ?? null,
            'plan' => $company['plan'] ?? null,
            'max_employees' => $company['max_employees'] ?? null,
            'max_admins' => $company['max_admins'] ?? max(count($admins), (int) config('tenancy.default_admin_count')),
            'expires_at' => $company['expires_at'] ?? null,
            'settings' => [],
        ]);

        try {
            $this->databases->create($database);
            $this->tenancy->initialize($tenant);
            $this->databases->migrate();
            $created = DB::connection('tenant')->transaction(fn () => $this->seed($admins));
            $tenant->forceFill(['status' => Tenant::STATUS_ACTIVE])->save();
        } catch (Throwable $e) {
            $this->tenancy->end();
            if ($this->databases->exists($database)) {
                $this->databases->drop($database);
            }
            $tenant->delete();
            throw $e;
        }

        return ['tenant' => $tenant, 'admins' => $created];
    }

    /**
     * Default settings, working time, leave types and the admin accounts.
     *
     * @param  list<array{name?: ?string, employee_code?: ?string, email?: ?string, password?: ?string}>  $admins
     * @return list<array{user: User, password: ?string}>
     */
    private function seed(array $admins): array
    {
        $headOffice = $this->seedDefaults();

        $created = [];
        foreach (array_values($admins) as $i => $admin) {
            $number = $i + 1;
            $generated = empty($admin['password']) ? Str::password(12, symbols: false) : null;
            $user = User::query()->create([
                'employee_code' => $admin['employee_code'] ?? "ADMIN{$number}",
                'name' => $admin['name'] ?? "Administrator {$number}",
                'email' => $admin['email'] ?? null,
                'password' => $admin['password'] ?? $generated,
                'role' => Role::Admin,
                'department_id' => $headOffice->id,
                'hire_date' => now()->toDateString(),
                'must_change_password' => $generated !== null,
            ]);
            $created[] = ['user' => $user, 'password' => $generated];
        }
        $headOffice->forceFill(['head_user_id' => $created[0]['user']->id])->save();

        return $created;
    }

    /**
     * A new company's starting set-up: settings, the standard shift, leave and
     * missed-punch types and a Head Office unit (returned). Also used when a
     * company's data is reset to a fresh start.
     */
    public function seedDefaults(): Department
    {
        foreach (config('tenancy.defaults') as $key => $value) {
            Setting::query()->create(['key' => $key, 'value' => $value]);
        }

        $morning = Timetable::query()->create(['name' => 'Morning', 'start_time' => '08:00', 'end_time' => '12:00']);
        $afternoon = Timetable::query()->create(['name' => 'Afternoon', 'start_time' => '13:00', 'end_time' => '17:00']);
        $shift = Shift::query()->create(['name' => 'Standard 08:00–17:00', 'is_default' => true]);
        $shift->timetables()->attach([$morning->id => ['position' => 1], $afternoon->id => ['position' => 2]]);

        $leaveTypes = [
            ['Annual leave', 'annual', 18, true, false, '#10B981'],
            ['Sick leave', 'sick', 7, true, false, '#F59E0B'],
            ['Special leave', 'special', 90, true, true, '#8B5CF6'],
            ['Unpaid leave', 'unpaid', 30, false, false, '#64748B'],
        ];
        foreach ($leaveTypes as $i => [$name, $leaveCode, $days, $paid, $attachment, $color]) {
            LeaveType::query()->create([
                'name' => $name, 'code' => $leaveCode, 'days_per_year' => $days,
                'is_paid' => $paid, 'requires_attachment' => $attachment, 'position' => $i, 'color' => $color,
            ]);
        }

        foreach ([['Normal (on site)', 'normal'], ['Forgot to punch', 'forget'], ['Device or GPS problem', 'device']] as [$name, $typeCode]) {
            CorrectionType::query()->create(['name' => $name, 'code' => $typeCode]);
        }

        return Department::query()->create(['name' => 'Head Office', 'code' => 'HQ', 'kind' => 'branch', 'default_shift_id' => $shift->id]);
    }
}
