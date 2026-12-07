<?php

namespace Tests\Feature;

use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SharedApprovalAndLeaversTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutDefer();
        Http::preventStrayRequests();
        Http::fake(['exp.host/*' => fn (Request $request) => Http::response(['data' => array_fill(0, count($request->data()), ['status' => 'ok', 'id' => 't'])])]);
    }

    /**
     * @param  array<string, User>  $company
     */
    private function leaveRequest(array $company): int
    {
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');

        return $this->actingAsTenantUser($company['staff'])->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-04', 'reason' => 'Rest',
        ])->assertCreated()->json('data.id');
    }

    public function test_once_the_supervisor_decides_hr_no_longer_sees_the_request_and_cannot_decide_it_again(): void
    {
        $company = $this->company();
        ['supervisor' => $supervisor, 'admin' => $admin] = $company;
        $id = $this->leaveRequest($company);

        $this->actingAsTenantUser($admin)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(1, 'data');
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")->assertOk();

        $this->actingAsTenantUser($admin)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(0, 'data');
        $this->actingAsTenantUser($admin)->postJson("/api/v1/leave/requests/{$id}/reject", ['note' => 'No'])
            ->assertStatus(409)->assertJsonPath('error', 'NOT_PENDING')->assertJsonPath('message', 'Sam Supervisor already approved this request.');
        $this->assertSame('approved', LeaveRequest::query()->find($id)->status->value);
        $this->assertSame(0, $supervisor->notifications()->where('type', 'leave.submitted')->count());
    }

    public function test_hr_removes_someone_who_left_and_their_history_is_kept(): void
    {
        $company = $this->company();
        ['staff' => $staff, 'admin' => $admin, 'supervisor' => $supervisor] = $company;
        $id = $this->leaveRequest($company);
        $this->assertSame(1, $supervisor->notifications()->count());

        $this->actingAsTenantUser($admin)->deleteJson("/api/v1/employees/{$staff->id}", ['reason' => 'Moved abroad'])
            ->assertOk()->assertJsonPath('data.status', 'inactive');

        $this->assertSame('cancelled', LeaveRequest::query()->find($id)->status->value);
        $this->assertSame(0, $supervisor->notifications()->count());
        $this->actingAsTenantUser($admin)->getJson('/api/v1/employees')->assertJsonMissing(['employee_code' => 'KH-0241']);
        $this->actingAsTenantUser($admin)->getJson('/api/v1/employees?status=inactive')->assertJsonFragment(['employee_code' => 'KH-0241']);
        $this->assertNotNull(User::query()->find($staff->id), 'the record stays for past reports');
    }

    public function test_supervisors_cannot_remove_staff_and_no_one_can_remove_themselves(): void
    {
        ['staff' => $staff, 'admin' => $admin, 'supervisor' => $supervisor] = $this->company();

        $this->actingAsTenantUser($supervisor)->deleteJson("/api/v1/employees/{$staff->id}")->assertForbidden();
        $this->actingAsTenantUser($admin)->deleteJson("/api/v1/employees/{$admin->id}")->assertForbidden();
        $this->assertSame('active', $staff->fresh()->status);
    }
}
