<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\User;
use Tests\TestCase;

/**
 * An employee's contact details (phone, email) are shown only to the company's HR
 * admins and to supervisors of the employee's own unit, never to other staff.
 */
class EmployeeContactTest extends TestCase
{
    /**
     * @return array<string, mixed>
     */
    private function setUpCompany(): array
    {
        $company = $this->company();
        $company['staff']->update(['phone' => '+85512345678', 'email' => 'sokha@acme.test', 'position' => 'Driver']);
        $sales = Department::factory()->create(['name' => 'Sales']);
        $company['otherSupervisor'] = User::factory()->supervisor()->create(['employee_code' => 'SUP-2', 'department_id' => $sales->id]);
        $sales->update(['head_user_id' => $company['otherSupervisor']->id]);
        $company['colleague'] = User::factory()->create(['employee_code' => 'KH-0242', 'department_id' => $company['department']->id]);

        return $company;
    }

    public function test_hr_admins_and_the_units_supervisor_see_the_contact_details(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->setUpCompany();

        foreach ([$admin, $supervisor] as $viewer) {
            $this->flushHeaders();
            $this->actingAsTenantUser($viewer, client: 'web')->getJson("/api/v1/employees/{$staff->id}")->assertOk()
                ->assertJsonPath('data.name', 'Sokha Kim')->assertJsonPath('data.employee_code', 'KH-0241')
                ->assertJsonPath('data.phone', '+85512345678')->assertJsonPath('data.email', 'sokha@acme.test')
                ->assertJsonPath('data.department.id', $department->id)->assertJsonPath('data.position', 'Driver')
                ->assertJsonPath('data.status', 'active');
        }
    }

    public function test_staff_and_supervisors_of_other_units_cannot_see_them(): void
    {
        ['staff' => $staff, 'otherSupervisor' => $otherSupervisor, 'colleague' => $colleague] = $this->setUpCompany();

        $this->actingAsTenantUser($colleague)->getJson("/api/v1/employees/{$staff->id}")->assertForbidden();
        $this->flushHeaders();
        $this->actingAsTenantUser($colleague)->getJson('/api/v1/employees')->assertForbidden();
        $this->flushHeaders();
        $this->actingAsTenantUser($otherSupervisor)->getJson("/api/v1/employees/{$staff->id}")->assertForbidden();
        $this->flushHeaders();
        $this->actingAsTenantUser($otherSupervisor)->getJson('/api/v1/employees')->assertOk()
            ->assertJsonMissing(['phone' => '+85512345678'])->assertJsonMissing(['email' => 'sokha@acme.test']);
    }
}
