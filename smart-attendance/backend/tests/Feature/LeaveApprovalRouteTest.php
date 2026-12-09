<?php

namespace Tests\Feature;

use App\Models\LeaveBalance;
use App\Models\LeaveType;
use App\Models\User;
use Tests\TestCase;

/**
 * The company's leave approval rule: head only, head then HR, or HR only
 * (HR being the company's admins).
 */
class LeaveApprovalRouteTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutDefer();
    }

    public function test_admins_choose_the_rule_and_head_only_stays_the_default(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor] = $this->company();

        $this->actingAsTenantUser($admin)->getJson('/api/v1/settings')->assertJsonPath('data.leave_approval', 'head');
        $this->actingAsTenantUser($supervisor)->putJson('/api/v1/settings', ['leave_approval' => 'hr'])->assertForbidden();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['leave_approval' => 'nobody'])->assertUnprocessable();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['leave_approval' => 'head_then_hr'])->assertOk();
        $this->actingAsTenantUser($admin)->getJson('/api/v1/settings')->assertJsonPath('data.leave_approval', 'head_then_hr');
    }

    public function test_head_then_hr_needs_both_approvals_before_the_days_are_used(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['leave_approval' => 'head_then_hr'])->assertOk();
        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/approver')
            ->assertJsonPath('route', 'head_then_hr')->assertJsonPath('data.name', 'Sam Supervisor');
        $id = $this->submit($staff);

        // The head approves first: still pending, now waiting for HR, and nothing used yet.
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve", ['note' => 'OK from me'])
            ->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.waiting_for', 'hr')
            ->assertJsonPath('data.head_approval.name', 'Sam Supervisor')->assertJsonPath('data.head_approval.note', 'OK from me');
        $this->assertEquals(0, $this->used($staff));
        $this->assertSame('leave.head_approved', $staff->notifications()->latest('created_at')->first()->type);
        $this->assertSame('leave.submitted', $admin->notifications()->latest('created_at')->first()->type);
        $this->assertSame(0, $supervisor->notifications()->where('type', 'leave.submitted')->count(), 'the head\'s waiting alert is cleared');

        // It leaves the head's approvals list, and the head can no longer decide it.
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(0, 'data');
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/team')->assertJsonPath('pending.leave', 0);
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/reject")->assertForbidden()->assertJsonPath('error', 'WAITING_FOR_HR');

        // HR gives the final approval.
        $this->actingAsTenantUser($admin)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(1, 'data');
        $this->actingAsTenantUser($admin)->postJson("/api/v1/leave/requests/{$id}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.waiting_for', null)
            ->assertJsonPath('data.decided_by.name', $admin->name)->assertJsonPath('data.head_approval.name', 'Sam Supervisor');
        $this->assertEquals(1, $this->used($staff));
        $this->assertSame(1, $staff->notifications()->where('type', 'leave.approved')->count());
    }

    public function test_with_head_then_hr_a_head_can_still_reject_alone(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['leave_approval' => 'head_then_hr'])->assertOk();
        $id = $this->submit($staff);

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/reject", ['note' => 'Busy week'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->assertSame(0, $admin->notifications()->count());
    }

    public function test_hr_only_skips_the_head(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['leave_approval' => 'hr'])->assertOk();
        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/approver')->assertJsonPath('route', 'hr')->assertJsonPath('data', null);

        $id = $this->submit($staff);
        $this->assertSame(0, $supervisor->notifications()->count());
        $this->assertSame(1, $admin->notifications()->where('type', 'leave.submitted')->count());
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(0, 'data');
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")->assertForbidden();

        $this->actingAsTenantUser($admin)->postJson("/api/v1/leave/requests/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertEquals(1, $this->used($staff));
        $this->assertSame(0, $admin->notifications()->where('type', 'leave.submitted')->count(), 'HR\'s waiting alert is cleared');
    }

    public function test_head_only_is_decided_by_the_head_in_one_step(): void
    {
        ['supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $id = $this->submit($staff);

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.approval_route', 'head')->assertJsonPath('data.head_approval', null);
        $this->assertEquals(1, $this->used($staff));
    }

    private function submit(User $staff): int
    {
        $this->at('2026-12-02 09:00');
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();

        return $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'Rest',
        ])->assertCreated()->json('data.id');
    }

    private function used(User $staff): float
    {
        return (float) LeaveBalance::query()->where('user_id', $staff->id)
            ->where('leave_type_id', LeaveType::query()->where('code', 'annual')->value('id'))->value('used_days');
    }
}
