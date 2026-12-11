<?php

namespace Tests\Feature;

use App\Enums\Permission;
use App\Models\Department;
use App\Models\User;
use Tests\TestCase;

/**
 * The owner's role list, as agreed:
 * Admin: the whole company. Supervisor: reports for their department (read-only),
 * staff check-in control, add new staff. Staff: their own report, clock in and out,
 * and their own requests.
 */
class RolePermissionsTest extends TestCase
{
    public function test_admins_and_supervisors_see_the_same_staff_records_with_the_supervisor_limited_to_their_department(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $sales = Department::factory()->create(['name' => 'Sales']);
        $other = User::factory()->create(['employee_code' => 'KH-0300', 'name' => 'Other Department', 'department_id' => $sales->id]);

        $everyone = collect($this->actingAsTenantUser($admin)->getJson('/api/v1/employees?per_page=200')->assertOk()->json('data'))->keyBy('id');
        $team = collect($this->actingAsTenantUser($supervisor)->getJson('/api/v1/employees?per_page=200')->assertOk()->json('data'))->keyBy('id');

        $this->assertEqualsCanonicalizing([$supervisor->id, $staff->id], $team->keys()->all());
        $this->assertTrue($everyone->has($other->id));
        foreach ($team as $id => $person) {
            // Same rows from the same company database: only the list is narrower.
            $this->assertSame($everyone[$id]['employee_code'], $person['employee_code']);
            $this->assertSame($everyone[$id]['department_id'], $person['department_id']);
        }
    }

    public function test_each_role_can_do_what_was_agreed_and_nothing_more(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->company();

        // Admin: the whole company, including setup, leave types and shifts.
        $api = $this->actingAsTenantUser($admin);
        $api->getJson('/api/v1/settings')->assertOk();
        $api->getJson('/api/v1/punches')->assertOk();
        $api->getJson('/api/v1/reports/monthly')->assertOk();
        $api->getJson('/api/v1/audit-log')->assertOk();

        // Supervisor: department reports (read-only), check-in control, add staff.
        $api = $this->actingAsTenantUser($supervisor);
        $api->getJson('/api/v1/reports/monthly')->assertOk();
        $api->getJson('/api/v1/punches')->assertOk();
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0400', 'name' => 'New Starter', 'department_id' => $department->id])->assertCreated();
        $api->putJson('/api/v1/settings', ['half_days' => [6]])->assertForbidden();
        $api->postJson('/api/v1/shifts', ['name' => 'Late'])->assertForbidden();
        $api->postJson('/api/v1/leave/types', ['name' => 'Study leave'])->assertForbidden();
        $api->deleteJson("/api/v1/employees/{$staff->id}")->assertForbidden();
        // Supervisors approve their department's requests (confirmed by the owner).
        $this->assertTrue($supervisor->hasPermission(Permission::RequestsApprove));

        // Staff: their own report, clock in and out, their own requests; no one else's data.
        $api = $this->actingAsTenantUser($staff);
        $api->getJson('/api/v1/reports/monthly')->assertOk();
        $api->getJson('/api/v1/attendance/today')->assertOk();
        $api->getJson('/api/v1/employees')->assertForbidden();
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0401', 'name' => 'Not Allowed'])->assertForbidden();
        $api->getJson('/api/v1/punches')->assertForbidden();
        $api->getJson('/api/v1/settings')->assertForbidden();

        // Admin of their own company: removes someone who left (history kept, no more sign-in).
        $this->actingAsTenantUser($admin)->deleteJson("/api/v1/employees/{$staff->id}")->assertOk();
        $this->assertSame('inactive', $staff->fresh()->status);
    }

    public function test_only_a_supervisor_or_an_admin_can_head_a_unit(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        // The head approves the unit's requests: a staff member could not.
        $api->patchJson("/api/v1/departments/{$department->id}", ['head_user_id' => $staff->id])->assertUnprocessable()->assertJsonValidationErrors('head_user_id');
        $api->patchJson("/api/v1/departments/{$department->id}", ['head_user_id' => $admin->id])->assertOk();
        $api->patchJson("/api/v1/departments/{$department->id}", ['head_user_id' => $supervisor->id])->assertOk();
        $this->assertSame($supervisor->id, $department->fresh()->head_user_id);
    }
}
