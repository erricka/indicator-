<?php

namespace Tests\Feature;

use App\Models\LeaveType;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Leave substitutes: optional; when chosen, the substitute accepts before the
 * request goes on for approval, and a decline sends it back to the requester.
 */
class LeaveSubstituteTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutDefer();
    }

    public function test_leave_can_still_be_sent_without_a_substitute(): void
    {
        ['supervisor' => $supervisor, 'staff' => $staff] = $this->company();

        $this->submit($staff)->assertCreated()->assertJsonPath('data.substitute', null)->assertJsonPath('data.waiting_for', 'head');
        $this->assertSame(1, $supervisor->notifications()->where('type', 'leave.submitted')->count());
    }

    public function test_the_substitute_accepts_and_the_request_goes_on_to_the_head(): void
    {
        ['supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->company();
        $colleague = User::factory()->create(['name' => 'Dara Colleague', 'department_id' => $department->id]);

        // Colleagues from the same unit come first in the list, without the requester.
        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/substitutes')->assertOk()
            ->assertJsonPath('data.0.same_unit', true)->assertJsonMissing(['id' => $staff->id, 'name' => $staff->name]);

        $id = $this->submit($staff, $colleague)->assertCreated()
            ->assertJsonPath('data.waiting_for', 'substitute')->assertJsonPath('data.substitute.name', 'Dara Colleague')
            ->assertJsonPath('data.substitute.status', 'pending')->json('data.id');

        // The substitute is asked; the head is not, and cannot decide yet.
        $this->assertSame(1, $colleague->notifications()->where('type', 'leave.cover_requested')->count());
        $this->assertSame(0, $supervisor->notifications()->where('type', 'leave.submitted')->count());
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/leave/requests?scope=approvals')->assertJsonCount(0, 'data');
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/team')->assertJsonPath('pending.leave', 0);
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")->assertStatus(409)->assertJsonPath('error', 'WAITING_FOR_SUBSTITUTE');

        // Only the substitute can answer.
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/cover/accept")->assertForbidden();
        $this->actingAsTenantUser($colleague)->getJson('/api/v1/leave/requests?scope=cover')->assertJsonCount(1, 'data')->assertJsonPath('data.0.user.name', 'Sokha Kim');
        $this->actingAsTenantUser($colleague)->postJson("/api/v1/leave/requests/{$id}/cover/accept")
            ->assertOk()->assertJsonPath('data.substitute.status', 'accepted')->assertJsonPath('data.waiting_for', 'head');
        $this->actingAsTenantUser($colleague)->postJson("/api/v1/leave/requests/{$id}/cover/accept")->assertStatus(409);
        $this->assertSame(0, $colleague->notifications()->where('type', 'leave.cover_requested')->count(), 'the cover alert is cleared');
        $this->assertSame(1, $staff->notifications()->where('type', 'leave.cover_accepted')->count());

        // Now it is the head's to decide.
        $this->assertSame(1, $supervisor->notifications()->where('type', 'leave.submitted')->count());
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_after_a_decline_the_requester_picks_someone_else_or_sends_it_without(): void
    {
        ['supervisor' => $supervisor, 'staff' => $staff, 'department' => $department] = $this->company();
        $first = User::factory()->create(['name' => 'First Choice', 'department_id' => $department->id]);
        $second = User::factory()->create(['name' => 'Second Choice', 'department_id' => $department->id]);
        $id = $this->submit($staff, $first)->json('data.id');

        $this->actingAsTenantUser($first)->postJson("/api/v1/leave/requests/{$id}/cover/decline", ['note' => 'I am at the site that week'])
            ->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.waiting_for', 'substitute')
            ->assertJsonPath('data.substitute.status', 'declined')->assertJsonPath('data.substitute.note', 'I am at the site that week');
        $this->assertSame(1, $staff->notifications()->where('type', 'leave.cover_declined')->count());
        $this->assertSame(0, $supervisor->notifications()->where('type', 'leave.submitted')->count());

        // Someone else; only the requester may change it.
        $this->actingAsTenantUser($first)->postJson("/api/v1/leave/requests/{$id}/substitute", ['substitute_id' => $second->id])->assertForbidden();
        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$id}/substitute", ['substitute_id' => $second->id])
            ->assertOk()->assertJsonPath('data.substitute.name', 'Second Choice')->assertJsonPath('data.substitute.status', 'pending');
        $this->assertSame(1, $second->notifications()->where('type', 'leave.cover_requested')->count());

        // Or no substitute at all: it goes straight on to the head.
        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$id}/substitute", ['substitute_id' => null])
            ->assertOk()->assertJsonPath('data.substitute', null)->assertJsonPath('data.waiting_for', 'head');
        $this->assertSame(0, $second->notifications()->where('type', 'leave.cover_requested')->count());
        $this->assertSame(1, $supervisor->notifications()->where('type', 'leave.submitted')->count());
        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$id}/substitute", ['substitute_id' => $second->id])->assertStatus(409);
    }

    public function test_the_substitute_must_be_an_active_colleague_who_is_not_away(): void
    {
        ['staff' => $staff, 'department' => $department] = $this->company();
        $away = User::factory()->create(['name' => 'Away Colleague', 'department_id' => $department->id]);
        $this->submit($away)->assertCreated();

        $this->submit($staff, $staff)->assertUnprocessable()->assertJsonPath('error', 'INVALID_SUBSTITUTE');
        $this->submit($staff, $away)->assertStatus(409)->assertJsonPath('error', 'SUBSTITUTE_ON_LEAVE');
    }

    public function test_withdrawing_the_request_clears_the_substitutes_alert(): void
    {
        ['staff' => $staff, 'department' => $department] = $this->company();
        $colleague = User::factory()->create(['department_id' => $department->id]);
        $id = $this->submit($staff, $colleague)->json('data.id');

        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$id}/cancel")->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame(0, $colleague->notifications()->where('type', 'leave.cover_requested')->count());
        $this->actingAsTenantUser($colleague)->postJson("/api/v1/leave/requests/{$id}/cover/accept")->assertStatus(409);
    }

    private function submit(User $user, ?User $substitute = null): TestResponse
    {
        $this->at('2026-12-02 09:00');
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();

        return $this->actingAsTenantUser($user)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'Rest',
        ] + ($substitute ? ['substitute_id' => $substitute->id] : []));
    }
}
