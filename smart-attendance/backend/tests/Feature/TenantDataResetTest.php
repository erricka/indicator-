<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\PlatformAuditEntry;
use App\Models\Department;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Location;
use App\Models\Setting;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantManager;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The platform owner wipes a company's data: attendance only, or back to a new company.
 */
class TenantDataResetTest extends TestCase
{
    /**
     * @return array{tenant: Tenant, admin: User, staff: User}
     */
    private function companyWithRecords(): array
    {
        Storage::fake('local');
        Storage::fake('public');
        $company = $this->company();
        ['staff' => $staff, 'admin' => $admin] = $company;
        $admin->update(['password' => 'admin-pass-1']);
        $this->at('2026-12-02 07:55');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();
        $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => LeaveType::query()->where('code', 'annual')->value('id'), 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'Family',
        ])->assertCreated();
        $staff->update(['avatar_path' => 'avatars/acme/staff.jpg']);
        Storage::disk('public')->put('avatars/acme/staff.jpg', 'jpeg');
        Storage::disk('local')->put('selfies/acme/2026-12-02/a.jpg', 'jpeg');
        Storage::disk('local')->put('exports/acme/2026-12/x/report.csv', 'csv');

        return $company;
    }

    public function test_only_the_platform_owner_can_reset_and_only_after_typing_the_company_code(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->companyWithRecords();

        $this->actingAsTenantUser($admin)->postJson("/api/v1/central/tenants/{$tenant->id}/reset-data", ['scope' => 'attendance', 'confirm' => 'acme'])->assertForbidden();
        $owner = $this->actingAsSuperAdmin();
        $owner->postJson("/api/v1/central/tenants/{$tenant->id}/reset-data", ['scope' => 'attendance', 'confirm' => 'ACME '])
            ->assertStatus(422)->assertJsonPath('error', 'CONFIRMATION_MISMATCH');
        $owner->postJson("/api/v1/central/tenants/{$tenant->id}/reset-data", ['scope' => 'all', 'confirm' => 'acme'])->assertStatus(422)->assertJsonValidationErrors('scope');

        $this->app->make(TenantManager::class)->initialize($tenant);
        $this->assertSame(1, AttendancePunch::query()->count());
    }

    public function test_attendance_reset_clears_records_but_keeps_people_and_set_up(): void
    {
        ['tenant' => $tenant, 'staff' => $staff] = $this->companyWithRecords();
        $people = User::query()->count();

        $this->actingAsSuperAdmin()->postJson("/api/v1/central/tenants/{$tenant->id}/reset-data", ['scope' => 'attendance', 'confirm' => 'acme'])
            ->assertOk()->assertJsonPath('deleted.attendance_punches', 1)->assertJsonPath('deleted.leave_requests', 1);

        $this->app->make(TenantManager::class)->initialize($tenant);
        $this->assertSame(0, AttendancePunch::query()->count());
        $this->assertSame(0, LeaveRequest::query()->count());
        $this->assertSame($people, User::query()->count());
        $this->assertSame(1, Location::query()->count());
        Storage::disk('local')->assertMissing('selfies/acme/2026-12-02/a.jpg');
        Storage::disk('local')->assertExists('exports/acme/2026-12/x/report.csv');
        Storage::disk('public')->assertExists('avatars/acme/staff.jpg');

        // Leave starts again from the full entitlement; the person can clock in again.
        $annual = collect($this->actingAsTenantUser($staff)->getJson('/api/v1/leave/balances')->json('data'))->firstWhere('code', 'annual');
        $this->assertEquals($annual['entitled'] ?? $annual['entitled_days'] ?? null, $annual['remaining']);
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();
        $this->assertSame(1, PlatformAuditEntry::query()->where('action', 'company.data_reset')->count());
    }

    public function test_full_reset_leaves_a_new_company_with_the_same_admins(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->companyWithRecords();
        Setting::query()->updateOrCreate(['key' => 'require_selfie'], ['value' => true]);

        $this->actingAsSuperAdmin()->postJson("/api/v1/central/tenants/{$tenant->id}/reset-data", ['scope' => 'everything', 'confirm' => 'acme'])
            ->assertOk()->assertJsonPath('scope', 'everything');

        $this->app->make(TenantManager::class)->initialize($tenant);
        $this->assertSame([$admin->id], User::query()->pluck('id')->all());
        $this->assertSame(['Head Office'], Department::query()->pluck('name')->all());
        $this->assertSame(0, Location::query()->count());
        $this->assertSame(['annual', 'sick', 'special', 'unpaid'], LeaveType::query()->orderBy('position')->pluck('code')->all());
        $this->assertFalse((bool) Setting::query()->find('require_selfie')?->value);
        $this->assertSame($admin->id, Department::query()->value('head_user_id'));
        Storage::disk('public')->assertMissing('avatars/acme/staff.jpg');
        Storage::disk('local')->assertMissing('exports/acme/2026-12/x/report.csv');

        // The admin signs in with the same ID and password and lands in a working company.
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => $admin->employee_code, 'password' => 'admin-pass-1'])->assertOk();
        $this->actingAsTenantUser($admin->fresh())->getJson('/api/v1/settings')->assertOk()->assertJsonPath('data.checkin_methods', ['gps', 'ip']);
        $this->actingAsTenantUser($admin->fresh())->getJson('/api/v1/employees')->assertOk()->assertJsonCount(1, 'data');
    }
}
