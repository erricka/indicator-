<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\EmploymentRecord;
use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class EmploymentHistoryTest extends TestCase
{
    private const MIGRATION = 'database/migrations/tenant/2026_12_01_072517_create_employment_history_table.php';

    public function test_a_transfer_closes_the_old_period_and_opens_a_new_one(): void
    {
        ['admin' => $admin, 'department' => $operations] = $this->company();
        $this->at('2026-12-10 09:00');
        $api = $this->actingAsTenantUser($admin);
        $id = $api->postJson('/api/v1/employees', [
            'employee_code' => 'KH-0400', 'phone' => '012 000 101', 'name' => 'Rithy Sok', 'department_id' => $operations->id, 'position' => 'Driver', 'hire_date' => '2025-03-01',
        ])->assertCreated()->json('data.id');
        $sales = Department::factory()->create(['name' => 'Sales']);

        $api->patchJson("/api/v1/employees/{$id}", ['department_id' => $sales->id, 'position' => 'Sales executive', 'effective_from' => '2026-12-01', 'change_reason' => 'Moved to the Sales team'])->assertOk();
        $api->patchJson("/api/v1/employees/{$id}", ['phone' => '+855 12 222 333'])->assertOk();

        $history = $api->getJson("/api/v1/employees/{$id}/history")->assertOk()->assertJsonCount(2, 'data');
        $history->assertJsonPath('data.0.effective_from', '2026-12-01')->assertJsonPath('data.0.effective_to', null)
            ->assertJsonPath('data.0.department.name', 'Sales')->assertJsonPath('data.0.position', 'Sales executive')
            ->assertJsonPath('data.0.reason', 'Moved to the Sales team')->assertJsonPath('data.0.changed_by.name', 'Ada Admin')
            ->assertJsonPath('data.1.effective_from', '2025-03-01')->assertJsonPath('data.1.effective_to', '2026-11-30')
            ->assertJsonPath('data.1.department.name', 'Operations')->assertJsonPath('data.1.position', 'Driver');
    }

    public function test_effective_dates_cannot_be_in_the_future_or_before_the_current_period(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $this->at('2026-12-10 09:00');
        $api = $this->actingAsTenantUser($admin);
        $api->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Team lead', 'effective_from' => '2026-12-05'])->assertOk();

        $api->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Manager', 'effective_from' => '2026-12-11'])->assertUnprocessable()->assertJsonPath('error', 'EFFECTIVE_DATE_IN_FUTURE');
        $api->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Manager', 'effective_from' => '2026-12-04'])->assertUnprocessable()->assertJsonPath('error', 'EFFECTIVE_DATE_TOO_EARLY');
        $this->assertSame('Team lead', $staff->fresh()->position);

        // Same day as the period began: a correction of that period, not a new one.
        $api->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Team leader', 'effective_from' => '2026-12-05'])->assertOk();
        $open = EmploymentRecord::query()->where('user_id', $staff->id)->whereNull('effective_to')->sole();
        $this->assertSame('Team leader', $open->position);
        $this->assertSame(2, EmploymentRecord::query()->where('user_id', $staff->id)->count());
    }

    public function test_history_keeps_names_after_a_unit_is_removed_and_stays_private(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff, 'department' => $operations] = $this->company();
        $temp = Department::factory()->create(['name' => 'Pop-up Store']);
        $api = $this->actingAsTenantUser($admin);
        $this->at('2026-12-10 09:00');
        $api->patchJson("/api/v1/employees/{$staff->id}", ['department_id' => $temp->id])->assertOk();
        $this->at('2026-12-20 09:00');
        $api->patchJson("/api/v1/employees/{$staff->id}", ['department_id' => $operations->id])->assertOk();
        $api->deleteJson("/api/v1/departments/{$temp->id}")->assertNoContent();

        $api->getJson("/api/v1/employees/{$staff->id}/history")
            ->assertJsonPath('data.1.department.name', 'Pop-up Store')->assertJsonPath('data.1.department.id', null)
            ->assertJsonPath('data.1.effective_to', '2026-12-19');
        $this->actingAsTenantUser($staff)->getJson("/api/v1/employees/{$admin->id}/history")->assertForbidden();
        $this->actingAsTenantUser($supervisor)->getJson("/api/v1/employees/{$admin->id}/history")->assertForbidden();
    }

    public function test_people_employed_before_the_history_get_one_open_period(): void
    {
        ['staff' => $staff] = $this->company();
        $migrate = fn (string $command) => Artisan::call($command, ['--database' => 'tenant', '--path' => self::MIGRATION, '--force' => true]);

        $migrate('migrate:rollback');
        $migrate('migrate');

        $this->assertSame(User::query()->count(), EmploymentRecord::query()->count());
        $row = EmploymentRecord::query()->where('user_id', $staff->id)->sole();
        $this->assertSame('Operations', $row->department_name);
        $this->assertNull($row->effective_to);
    }
}
