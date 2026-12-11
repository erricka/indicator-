<?php

namespace Tests\Feature;

use App\Models\LeaveRequest;
use App\Models\LeaveType;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LocalizationTest extends TestCase
{
    public function test_sign_in_errors_follow_the_requested_language(): void
    {
        $this->createTenant();

        $this->withHeader('Accept-Language', 'km')->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'wrong'])
            ->assertUnauthorized()->assertJsonPath('message', 'លេខកូដក្រុមហ៊ុន អត្តលេខបុគ្គលិក ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ។');
        $this->withHeader('Accept-Language', 'en')->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'wrong'])
            ->assertUnauthorized()->assertJsonPath('message', 'Company, employee ID or password is incorrect.');
    }

    public function test_api_errors_with_values_are_translated(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 06:30');

        $this->actingAsTenantUser($staff)->withHeader('Accept-Language', 'km')->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertStatus(409)->assertJsonPath('error', 'NOT_OPEN_YET')->assertJsonPath('message', 'ការចុះវត្តមានចូលបើកនៅម៉ោង 7:00 AM។');
    }

    public function test_people_choose_their_language_and_get_notifications_in_it(): void
    {
        $this->withoutDefer();
        Http::fake(['exp.host/*' => Http::response(['data' => [['status' => 'ok']]])]);
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $this->at('2026-12-02 09:00');

        $this->actingAsTenantUser($supervisor)->patchJson('/api/v1/me', ['language' => 'km'])->assertOk()->assertJsonPath('user.language', 'km');
        $this->actingAsTenantUser($supervisor)->patchJson('/api/v1/me', ['language' => 'fr'])->assertUnprocessable();

        // Sokha writes in English; Sam reads the request in Khmer.
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->actingAsTenantUser($staff)->withHeader('Accept-Language', 'en')->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'part' => 'am', 'reason' => 'Bank',
        ])->assertCreated();

        $notice = $supervisor->fresh()->notifications()->sole();
        $this->assertSame('រង់ចាំការអនុម័តរបស់អ្នក', $notice->data['body']);
        $this->assertStringContainsString('ច្បាប់ប្រចាំឆ្នាំ', $notice->data['title']);
        $this->assertStringContainsString('(ពេលព្រឹក)', $notice->data['title']);

        // Sam approves; Sokha (English) is told in English.
        $id = LeaveRequest::query()->where('user_id', $staff->id)->value('id');
        $this->actingAsTenantUser($supervisor)->withHeader('Accept-Language', 'km')->postJson("/api/v1/leave/requests/{$id}/approve", ['note' => 'OK'])->assertOk();
        $answer = $staff->fresh()->notifications()->sole();
        $this->assertSame('Annual leave Thu 3 Dec (morning) approved', $answer->data['title']);
        $this->assertSame('Sam Supervisor: OK', $answer->data['body']);
    }
}
