<?php

namespace Tests\Feature;

use App\Models\AttendanceAudit;
use App\Models\AttendancePunch;
use App\Models\CorrectionType;
use App\Models\Department;
use App\Models\DeviceToken;
use App\Models\Holiday;
use App\Models\LeaveBalance;
use App\Models\LeaveType;
use App\Models\OvertimeRequest;
use App\Models\Setting;
use App\Models\Timetable;
use App\Models\User;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class RequestWorkflowTest extends TestCase
{
    /** @var array<string, mixed> What the fake Expo push service answers for each message. */
    private array $expoTicket = ['status' => 'ok', 'id' => 'ticket-1'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutDefer();
        Http::preventStrayRequests();
        Http::fake(['exp.host/*' => fn (Request $request) => Http::response(['data' => array_fill(0, count($request->data()), $this->expoTicket)])]);
    }

    public function test_leave_is_counted_in_working_days_and_routed_to_the_department_head(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        Holiday::query()->create(['date' => '2026-12-10', 'name' => 'Human Rights Day']);
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');

        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/approver')->assertJsonPath('data.name', 'Sam Supervisor');

        // Mon 7 → Fri 11 Dec minus the Thursday holiday = 4 working days.
        $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-07', 'end_date' => '2026-12-13', 'reason' => 'Family trip',
        ])->assertCreated()->assertJsonPath('data.days', 4)->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approver.name', 'Sam Supervisor');

        $this->assertSame(1, $supervisor->notifications()->count());
        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/balances')
            ->assertJsonPath('data.0.entitled', 18)->assertJsonPath('data.0.pending', 4)->assertJsonPath('data.0.remaining', 18);
    }

    public function test_head_approves_balance_is_used_and_the_staff_member_gets_a_push(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        DeviceToken::query()->create(['user_id' => $staff->id, 'token' => 'ExponentPushToken[staff-phone]', 'platform' => 'ios']);
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-04', 'reason' => 'Rest',
        ])->json('data.id');

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve", ['note' => 'Enjoy'])
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.response_note', 'Enjoy')->assertJsonPath('data.decided_by.name', 'Sam Supervisor');

        $this->assertEquals(2, LeaveBalance::query()->where('user_id', $staff->id)->where('leave_type_id', $annual->id)->value('used_days'));
        $this->assertSame('leave.approved', $staff->notifications()->latest()->first()->type);
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'exp.host')
            && $r[0]['to'] === 'ExponentPushToken[staff-phone]'
            && str_contains($r[0]['title'], 'approved')
            && $r[0]['body'] === 'Sam Supervisor: Enjoy');
    }

    public function test_hourly_and_half_day_leave_count_a_share_of_the_day(): void
    {
        ['staff' => $staff] = $this->company();
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        $api = $this->actingAsTenantUser($staff);

        $api->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-07', 'end_date' => '2026-12-07', 'part' => 'time', 'start_time' => '08:00', 'end_time' => '10:00', 'reason' => 'Clinic'])
            ->assertCreated()->assertJsonPath('data.days', 0.25)->assertJsonPath('data.start_time', '08:00');
        $api->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-08', 'end_date' => '2026-12-08', 'part' => 'pm', 'reason' => 'Bank'])
            ->assertCreated()->assertJsonPath('data.days', 0.5);
        $api->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-07', 'end_date' => '2026-12-07', 'reason' => 'Clash'])
            ->assertStatus(409)->assertJsonPath('error', 'OVERLAPPING_LEAVE');
    }

    public function test_leave_with_a_minimum_service_rule_is_refused_until_the_person_is_eligible(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $this->at('2026-12-02 09:00');
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $staff->forceFill(['hire_date' => '2026-09-01'])->save();

        $this->actingAsTenantUser($admin)->patchJson("/api/v1/leave/types/{$annual->id}", ['min_service_months' => 6])
            ->assertOk()->assertJsonPath('data.min_service_months', 6);

        $request = ['leave_type_id' => $annual->id, 'start_date' => '2026-12-07', 'end_date' => '2026-12-07', 'reason' => 'Rest'];
        $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', $request)
            ->assertUnprocessable()->assertJsonPath('error', 'NOT_ELIGIBLE');

        // From the day the six months are complete the same request is accepted.
        $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [...$request, 'start_date' => '2027-03-01', 'end_date' => '2027-03-01'])
            ->assertCreated();
    }

    public function test_leave_beyond_the_balance_is_refused(): void
    {
        ['staff' => $staff] = $this->company();
        $sick = LeaveType::query()->where('code', 'sick')->firstOrFail();
        $this->at('2026-12-02 09:00');

        $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $sick->id, 'start_date' => '2026-12-07', 'end_date' => '2026-12-18', 'reason' => 'Long',
        ])->assertUnprocessable()->assertJsonPath('error', 'INSUFFICIENT_LEAVE');
    }

    public function test_only_the_requesters_managers_can_decide(): void
    {
        ['staff' => $staff, 'department' => $department] = $this->company();
        $outsider = User::factory()->supervisor()->create(['department_id' => Department::factory()->create(['name' => 'Finance'])->id]);
        $colleague = User::factory()->create(['department_id' => $department->id]);
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'x'])->json('data.id');

        $this->actingAsTenantUser($outsider)->postJson("/api/v1/leave/requests/{$id}/approve")->assertForbidden();
        $this->actingAsTenantUser($colleague)->postJson("/api/v1/leave/requests/{$id}/approve")->assertForbidden();
        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$id}/approve")->assertForbidden();
    }

    public function test_cancelling_pending_leave_and_admin_revoking_approved_leave_restores_the_balance(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->company();
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        $first = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'a'])->json('data.id');
        $this->actingAsTenantUser($staff)->postJson("/api/v1/leave/requests/{$first}/cancel")->assertJsonPath('data.status', 'cancelled');

        $second = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-04', 'end_date' => '2026-12-04', 'reason' => 'b'])->json('data.id');
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$second}/approve")->assertOk();
        $this->actingAsTenantUser($admin)->postJson("/api/v1/leave/requests/{$second}/cancel")->assertJsonPath('data.status', 'cancelled');
        $this->assertEquals(0, LeaveBalance::query()->where('user_id', $staff->id)->where('leave_type_id', $annual->id)->value('used_days'));
    }

    public function test_balances_renew_every_year_and_old_years_are_kept(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-31 10:00');
        $this->artisan('leave:rollover')->assertSuccessful();
        $this->at('2027-01-01 00:15');
        $this->artisan('leave:rollover')->assertSuccessful();

        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $periods = LeaveBalance::query()->where('user_id', $staff->id)->where('leave_type_id', $annual->id)->orderBy('period_start')->pluck('period_start')->map->toDateString()->all();
        $this->assertSame(['2026-01-01', '2027-01-01'], $periods);
    }

    public function test_leave_can_renew_on_the_hire_anniversary_instead(): void
    {
        ['staff' => $staff] = $this->company();
        Setting::query()->updateOrCreate(['key' => 'leave_reset_basis'], ['value' => 'hire_anniversary']);
        $staff->update(['hire_date' => '2024-03-15']);
        $this->at('2026-12-02 09:00');

        $this->actingAsTenantUser($staff)->getJson('/api/v1/leave/balances')
            ->assertJsonPath('data.0.period_start', '2026-03-15')->assertJsonPath('data.0.period_end', '2027-03-14');
    }

    public function test_missed_attendance_with_a_photo_is_approved_into_a_punch(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $this->at('2026-12-02 15:00');
        $morning = Timetable::query()->where('name', 'Morning')->firstOrFail();
        $forget = CorrectionType::query()->where('code', 'forget')->firstOrFail();

        $id = $this->actingAsTenantUser($staff)->post('/api/v1/corrections', [
            'work_date' => '2026-12-02', 'timetable_id' => $morning->id, 'punch_type' => 'in', 'requested_time' => '07:58',
            'correction_type_id' => $forget->id, 'reason' => 'Phone battery died', 'photo' => UploadedFile::fake()->image('gate.jpg'),
        ], ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('data.has_attachment', true)->json('data.id');

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/corrections/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'approved');

        $punch = AttendancePunch::query()->sole();
        $this->assertSame('correction', $punch->source);
        $this->assertSame('normal', $punch->status);
        $this->assertSame('07:58', $punch->punched_at->setTimezone('Asia/Phnom_Penh')->format('H:i'));
        $this->assertSame(1, AttendanceAudit::query()->where('action', 'correction')->count());
    }

    public function test_rejected_requests_tell_the_staff_member_why(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $this->at('2026-12-02 18:00');
        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/overtime', ['work_date' => '2026-12-02', 'start_time' => '17:00', 'end_time' => '19:30', 'reason' => 'Release'])
            ->assertCreated()->assertJsonPath('data.minutes', 150)->json('data.id');

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/overtime/{$id}/reject", ['note' => 'Not pre-approved'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');
        $notice = $staff->notifications()->sole();
        $this->assertSame('overtime.rejected', $notice->type);
        $this->assertSame('Sam Supervisor: Not pre-approved', $notice->data['body']);
    }

    public function test_approvers_see_waiting_requests_from_their_team_only(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $other = User::factory()->create(['department_id' => Department::factory()->create(['name' => 'Finance'])->id]);
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        foreach ([$staff, $other] as $person) {
            $this->actingAsTenantUser($person)->postJson('/api/v1/leave/requests', ['leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'reason' => 'x'])->assertCreated();
        }

        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/leave/requests?scope=approvals')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.user.name', 'Sokha Kim');
        $this->actingAsTenantUser($supervisor)->getJson('/api/v1/team')->assertOk()->assertJsonPath('pending.leave', 1);
    }

    public function test_devices_register_and_admins_can_broadcast_announcements(): void
    {
        ['staff' => $staff, 'admin' => $admin, 'department' => $department] = $this->company();
        $this->actingAsTenantUser($staff)->postJson('/api/v1/devices', ['token' => 'ExponentPushToken[abc]', 'platform' => 'android'])->assertOk();
        $this->actingAsTenantUser($staff)->postJson('/api/v1/devices', ['token' => 'not-a-token'])->assertUnprocessable();

        $this->actingAsTenantUser($admin)->postJson('/api/v1/notifications/broadcast', ['title' => 'Office closed Friday', 'body' => 'Water festival', 'department_ids' => [$department->id]])
            ->assertOk()->assertJsonPath('sent_to', 2);
        Http::assertSent(fn (Request $r) => collect($r->data())->contains(fn ($m) => $m['to'] === 'ExponentPushToken[abc]' && $m['title'] === 'Office closed Friday'));
        $this->actingAsTenantUser($staff)->getJson('/api/v1/notifications')->assertJsonPath('unread', 1)->assertJsonPath('data.0.data.title', 'Office closed Friday');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/notifications/broadcast', ['title' => 'x', 'body' => 'y'])->assertForbidden();
    }

    public function test_firebase_delivers_announcements_and_removes_unregistered_devices(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $token = 'example:'.str_repeat('a', 45);
        $this->actingAsTenantUser($staff)->postJson('/api/v1/devices', ['token' => $token, 'platform' => 'ios'])->assertOk();

        $credentials = tempnam(sys_get_temp_dir(), 'test-fcm-');
        openssl_pkey_export(openssl_pkey_new(['private_key_bits' => 2048]), $key);
        file_put_contents($credentials, json_encode(['client_email' => 'firebase@example.test', 'private_key' => $key], JSON_THROW_ON_ERROR));
        config(['services.fcm.project_id' => 'attendance-test', 'services.fcm.credentials' => $credentials]);
        $endpoint = 'https://fcm.googleapis.com/v1/projects/attendance-test/messages:send';
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'test-access-token']),
            $endpoint => Http::response(['error' => ['details' => [[
                '@type' => 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                'errorCode' => 'UNREGISTERED',
            ]]]], 404),
        ]);

        try {
            $this->actingAsTenantUser($admin)->postJson('/api/v1/notifications/broadcast', [
                'title' => 'Office closed', 'body' => 'Water festival', 'user_ids' => [$staff->id],
            ])->assertOk()->assertJsonPath('sent_to', 1);
        } finally {
            unlink($credentials);
        }

        Http::assertSent(fn (Request $request) => $request->url() === $endpoint
            && $request->hasHeader('Authorization', 'Bearer test-access-token')
            && $request['message']['token'] === $token
            && $request['message']['notification']['title'] === 'Office closed'
            && $request['message']['data']['screen'] === 'notifications'
            // Firebase refuses a message whose data uses one of its own key names.
            && ! array_key_exists('from', $request['message']['data'])
            && $request['message']['data']['x_from'] === $admin->name
            && $request['message']['webpush']['headers']['Urgency'] === 'high');
        Http::assertSentCount(2);
        $this->assertFalse(DeviceToken::query()->where('token', $token)->exists());
    }

    public function test_a_refused_push_logs_googles_reason_and_drops_a_bad_token_only(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $bad = 'example:'.str_repeat('c', 45);
        $this->actingAsTenantUser($staff)->postJson('/api/v1/devices', ['token' => $bad, 'platform' => 'android'])->assertOk();
        openssl_pkey_export(openssl_pkey_new(['private_key_bits' => 2048]), $key);
        config(['services.fcm.project_id' => 'attendance-test', 'services.fcm.credentials' => json_encode(['client_email' => 'firebase@example.test', 'private_key' => $key], JSON_THROW_ON_ERROR)]);
        $refusal = fn (string $message) => Http::response(['error' => ['status' => 'INVALID_ARGUMENT', 'message' => $message, 'details' => [[
            '@type' => 'type.googleapis.com/google.firebase.fcm.v1.FcmError', 'errorCode' => 'INVALID_ARGUMENT',
        ]]]], 400);
        Cache::flush();
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'test-access-token']),
            'https://fcm.googleapis.com/*' => Http::sequence()
                ->pushResponse($refusal('Invalid value at \'message.android.notification\''))
                ->pushResponse($refusal('The registration token is not a valid FCM registration token')),
        ]);
        Log::spy();
        $send = fn () => $this->actingAsTenantUser($admin)->postJson('/api/v1/notifications/broadcast', ['title' => 'Test', 'body' => 'Hello', 'user_ids' => [$staff->id]])->assertOk();

        // A fault in the message itself is no reason to forget the phone.
        $send();
        $this->assertTrue(DeviceToken::query()->where('token', $bad)->exists());
        Log::shouldHaveReceived('warning')->with('FCM push failed', \Mockery::on(fn ($c) => $c['code'] === 'INVALID_ARGUMENT' && str_contains($c['reason'], 'message.android')));

        $send();
        $this->assertFalse(DeviceToken::query()->where('token', $bad)->exists());
    }

    public function test_browsers_get_the_firebase_web_settings_once_they_are_set(): void
    {
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);
        $api->getJson('/api/v1/devices/web-push')->assertOk()->assertExactJson(['enabled' => false]);

        config([
            'services.fcm.project_id' => 'attendance-test', 'services.fcm.credentials' => '/keys/firebase.json',
            'services.fcm.web' => ['api_key' => 'web-api-key', 'app_id' => '1:42:web:abc', 'sender_id' => 42, 'vapid_key' => 'BPublicKey'],
        ]);
        $api->getJson('/api/v1/devices/web-push')->assertOk()->assertExactJson([
            'enabled' => true,
            'firebase' => ['apiKey' => 'web-api-key', 'appId' => '1:42:web:abc', 'messagingSenderId' => '42', 'projectId' => 'attendance-test'],
            'vapid_key' => 'BPublicKey',
        ]);

        // A browser that could not turn notifications on says why, for the log.
        Log::spy();
        $api->postJson('/api/v1/devices/web-push/report', ['stage' => 'token-failed', 'detail' => 'AbortError', 'permission' => 'granted', 'home_screen' => true])->assertOk();
        Log::shouldHaveReceived('warning')->with('Web push setup failed', \Mockery::on(fn ($c) => $c['stage'] === 'token-failed' && $c['home_screen'] === true));
    }

    public function test_the_phone_learns_whether_push_works_and_the_key_may_be_pasted_as_text(): void
    {
        ['staff' => $staff] = $this->company();
        $token = 'example:'.str_repeat('b', 45);
        $register = fn () => $this->actingAsTenantUser($staff)->postJson('/api/v1/devices', ['token' => $token, 'platform' => 'android'])->assertOk();

        // No Firebase: the app shows notifications itself.
        $register()->assertJsonPath('push', false);

        // The key's JSON pasted into the variable, its line breaks written as "\n".
        openssl_pkey_export(openssl_pkey_new(['private_key_bits' => 2048]), $key);
        $pasted = json_encode(['client_email' => 'firebase@example.test', 'private_key' => str_replace("\n", '\\n', $key)], JSON_THROW_ON_ERROR);
        config(['services.fcm.project_id' => 'attendance-test', 'services.fcm.credentials' => $pasted]);
        Http::fake(['https://oauth2.googleapis.com/token' => Http::sequence()
            ->push(['access_token' => 'test-access-token'])
            ->push(['error' => 'invalid_grant'], 400)]);
        $register()->assertJsonPath('push', true);

        // Google refuses the key: the phone is told, and the reason is logged.
        Cache::flush();
        Log::spy();
        $register()->assertJsonPath('push', false);
        Log::shouldHaveReceived('warning')->with('FCM authentication failed', ['reason' => 'Google refused the key (400 invalid_grant).']);
    }

    public function test_devices_expo_reports_as_gone_are_removed(): void
    {
        $this->expoTicket = ['status' => 'error', 'message' => 'not registered', 'details' => ['error' => 'DeviceNotRegistered']];
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        DeviceToken::query()->create(['user_id' => $staff->id, 'token' => 'ExponentPushToken[old-phone]']);

        $this->actingAsTenantUser($admin)->postJson('/api/v1/notifications/broadcast', ['title' => 'Hi', 'body' => 'There', 'user_ids' => [$staff->id]])->assertOk();

        $this->assertSame(0, DeviceToken::query()->count());
    }

    public function test_overtime_reaches_the_units_supervisors_even_without_a_head(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'department' => $department, 'admin' => $admin] = $this->company();
        $department->update(['head_user_id' => null]);
        $second = User::factory()->supervisor()->create(['employee_code' => 'SUP-2', 'name' => 'Sina Supervisor', 'department_id' => $department->id]);

        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/overtime', ['work_date' => '2026-12-02', 'start_time' => '17:00', 'end_time' => '19:30', 'reason' => 'Stock count'])
            ->assertCreated()->json('data.id');

        // The unit's supervisor approves it (not an admin), and every supervisor of the unit is told.
        $this->assertSame($supervisor->id, OvertimeRequest::query()->find($id)->approver_id);
        foreach ([$supervisor, $second] as $person) {
            $notice = $person->fresh()->notifications()->sole();
            $this->assertSame('overtime.submitted', $notice->type);
            $this->assertSame('approvals', $notice->data['screen']);
        }
        $this->assertSame(0, $admin->fresh()->notifications()->count());
        $this->actingAsTenantUser($second)->getJson('/api/v1/overtime?scope=approvals')->assertOk()->assertJsonPath('data.0.id', $id);

        // Once one of them decides, the others' "waiting" alerts go away.
        $this->actingAsTenantUser($second)->postJson("/api/v1/overtime/{$id}/approve")->assertOk();
        $this->assertSame(0, $supervisor->fresh()->notifications()->count());
    }

    public function test_a_supervisor_is_told_even_when_someone_else_heads_the_unit(): void
    {
        ['staff' => $staff, 'department' => $department, 'admin' => $admin] = $this->company();
        $department->update(['head_user_id' => $admin->id]);
        $supervisor = User::query()->where('employee_code', 'SUP-1')->sole();

        $this->actingAsTenantUser($staff)->postJson('/api/v1/overtime', ['work_date' => '2026-12-02', 'start_time' => '17:00', 'end_time' => '18:00', 'reason' => 'Delivery'])->assertCreated();

        $this->assertSame('overtime.submitted', $admin->fresh()->notifications()->sole()->type);
        $this->assertSame('overtime.submitted', $supervisor->fresh()->notifications()->sole()->type);
    }
}
