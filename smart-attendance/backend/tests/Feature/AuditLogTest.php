<?php

namespace Tests\Feature;

use App\Models\AuditEntry;
use App\Models\Department;
use App\Models\PlatformAuditEntry;
use App\Models\Shift;
use App\Models\Timetable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AuditLogTest extends TestCase
{
    public function test_admin_changes_are_logged_with_only_what_changed(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $hq = Department::query()->where('code', 'HQ')->value('id');

        $this->actingAsTenantUser($admin)->withServerVariables(['REMOTE_ADDR' => '198.51.100.20'])
            ->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Senior cashier', 'department_id' => $hq])->assertOk();

        $entry = AuditEntry::query()->where('action', 'employee.updated')->sole();
        $this->assertSame($admin->id, $entry->actor_id);
        $this->assertSame('Ada Admin', $entry->actor_name);
        $this->assertSame('Sokha Kim (KH-0241)', $entry->subject_label);
        $this->assertSame((string) $staff->id, $entry->subject_id);
        $this->assertSame('198.51.100.20', $entry->ip);
        $this->assertEqualsCanonicalizing(['department_id', 'position'], array_keys($entry->after));
        $this->assertSame('Senior cashier', $entry->after['position']);
        $this->assertSame($staff->position, $entry->before['position']);
        $this->assertSame($hq, $entry->after['department_id']);
    }

    public function test_passwords_and_secrets_never_reach_the_log(): void
    {
        ['admin' => $admin, 'staff' => $staff, 'office' => $office] = $this->company();
        $staff->forceFill(['role' => 'supervisor'])->saveQuietly();   // staff have no password
        $api = $this->actingAsTenantUser($admin);

        $api->postJson("/api/v1/employees/{$staff->id}/reset-password")->assertOk();
        $api->putJson('/api/v1/settings', ['telegram_bot_token' => '123456:secret-bot-token', 'max_gps_accuracy_meters' => 40])->assertOk();
        $api->getJson("/api/v1/locations/{$office->id}/qr?rotate=1")->assertOk();

        $this->assertTrue(AuditEntry::query()->where('action', 'employee.password_reset')->where('subject_id', (string) $staff->id)->exists());
        $token = AuditEntry::query()->where('subject_type', 'setting')->where('subject_id', 'telegram_bot_token')->sole();
        $this->assertSame('••••••', $token->after['value']);
        $this->assertSame(40, AuditEntry::query()->where('subject_id', 'max_gps_accuracy_meters')->sole()->after['value']);
        $site = AuditEntry::query()->where('action', 'site.updated')->sole();
        $this->assertSame(['qr_secret' => '••••••'], $site->after);

        $everything = AuditEntry::query()->get()->toJson();
        $this->assertStringNotContainsString('secret-bot-token', $everything);
        $this->assertStringNotContainsString('test-qr-secret', $everything);
        $this->assertStringNotContainsString('$2y$', $everything);
    }

    public function test_only_admins_read_the_log_and_supervisor_actions_are_in_it(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->company();

        $this->actingAsTenantUser($supervisor)->postJson('/api/v1/employees', [
            'employee_code' => 'KH-0300', 'phone' => '012 000 102', 'name' => 'Vanna Lim', 'department_id' => $department->id,
        ])->assertCreated();

        $this->actingAsTenantUser($staff)->getJson('/api/v1/audit-log')->assertForbidden();
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/audit-log')->assertForbidden();

        $this->actingAsTenantUser($admin)->getJson('/api/v1/audit-log')->assertOk()
            ->assertJsonPath('data.0.action', 'employee.created')
            ->assertJsonPath('data.0.actor.name', 'Sam Supervisor')
            ->assertJsonPath('data.0.subject.label', 'Vanna Lim (KH-0300)')
            ->assertJsonPath('data.0.after.employee_code', 'KH-0300')
            ->assertJsonMissingPath('data.0.after.password');
    }

    public function test_imports_and_assignments_are_one_entry_each(): void
    {
        ['admin' => $admin, 'department' => $department, 'office' => $office] = $this->company();
        $page = '<h1>Annual Public Holidays 2027</h1><dl><dt>01 January</dt><span>:</span><dd>International New Year\'s Day</dd><dt>07 January</dt><span>:</span><dd>Victory over Genocide Day</dd></dl>';
        Http::fake(['nbc.gov.kh/*' => Http::response($page)]);
        $api = $this->actingAsTenantUser($admin);

        $api->postJson('/api/v1/holidays/import', ['year' => 2027])->assertOk()->assertJsonPath('imported', 2);
        $api->patchJson("/api/v1/departments/{$department->id}", ['location_ids' => [$office->id]])->assertOk();
        $morning = Timetable::query()->where('name', 'Morning')->value('id');
        $shift = Shift::query()->where('is_default', true)->sole();
        $api->patchJson("/api/v1/shifts/{$shift->id}", ['timetable_ids' => [$morning]])->assertOk();

        $this->assertSame(0, AuditEntry::query()->where('action', 'holiday.created')->count());
        $import = AuditEntry::query()->where('action', 'holidays.imported')->sole();
        $this->assertSame(['country_code' => 'KH', 'imported' => 2, 'year' => 2027], collect($import->after)->sortKeys()->all());
        $sites = AuditEntry::query()->where('action', 'department.sites_changed')->sole();
        $this->assertSame([], $sites->before['location_ids']);
        $this->assertSame([$office->id], $sites->after['location_ids']);
        $this->assertSame([$morning], AuditEntry::query()->where('action', 'shift.sessions_changed')->sole()->after['timetable_ids']);
    }

    public function test_company_setup_and_background_jobs_leave_no_entries(): void
    {
        $this->company();
        Artisan::call('leave:rollover');
        Artisan::call('attendance:remind');

        $this->assertSame(0, AuditEntry::query()->count());
    }

    public function test_the_log_can_be_filtered(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($admin);
        $api->patchJson("/api/v1/employees/{$staff->id}", ['phone' => '+855 12 000 111'])->assertOk();
        $api->postJson('/api/v1/departments', ['name' => 'Kampot Branch', 'kind' => 'branch'])->assertCreated();

        $api->getJson('/api/v1/audit-log?type=department')->assertJsonCount(1, 'data')->assertJsonPath('data.0.subject.label', 'Kampot Branch');
        $api->getJson('/api/v1/audit-log?action=employee.')->assertJsonCount(1, 'data');
        $api->getJson('/api/v1/audit-log?search=sokha')->assertJsonCount(1, 'data');
        $api->getJson("/api/v1/audit-log?type=employee&subject_id={$staff->id}")->assertJsonPath('data.0.after.phone', '+85512000111');
        $api->getJson('/api/v1/audit-log?to=2000-01-01')->assertJsonCount(0, 'data');
    }

    public function test_platform_owner_actions_are_logged_centrally(): void
    {
        $owner = $this->actingAsSuperAdmin();
        $id = $owner->postJson('/api/v1/central/tenants', ['name' => 'Mekong Logistics', 'code' => 'mekong'])->assertCreated()->json('data.id');
        $owner->postJson("/api/v1/central/tenants/{$id}/suspend")->assertOk();
        $owner->postJson("/api/v1/central/tenants/{$id}/reset-admin-password")->assertOk();

        $this->assertSame(
            ['company.created', 'company.updated', 'company.admin_password_reset'],
            PlatformAuditEntry::query()->orderBy('id')->pluck('action')->all(),
        );
        $this->assertSame(['ADMIN1', 'ADMIN2', 'ADMIN3'], PlatformAuditEntry::query()->where('action', 'company.created')->sole()->after['admins']);
        $this->assertSame(['status' => 'suspended'], PlatformAuditEntry::query()->where('action', 'company.updated')->sole()->after);

        $owner->getJson("/api/v1/central/audit-log?tenant_id={$id}")->assertOk()->assertJsonCount(3, 'data')
            ->assertJsonPath('data.0.action', 'company.admin_password_reset')
            ->assertJsonPath('data.0.after.employee_code', 'ADMIN1')
            ->assertJsonPath('data.2.actor.name', 'Platform Owner');
        // Company setup itself adds nothing to the new company's own log.
        $this->assertSame(0, AuditEntry::query()->count());
    }

    public function test_company_accounts_cannot_read_the_platform_log(): void
    {
        ['admin' => $admin] = $this->company();

        $this->actingAsTenantUser($admin)->getJson('/api/v1/central/audit-log')->assertForbidden();
    }
}
