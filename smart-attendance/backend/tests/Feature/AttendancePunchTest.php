<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\DeviceToken;
use App\Models\Holiday;
use App\Models\Setting;
use App\Models\Timetable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AttendancePunchTest extends TestCase
{
    public function test_today_shows_the_two_sessions_and_the_next_action(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 07:30');

        $this->actingAsTenantUser($staff)->getJson('/api/v1/attendance/today')
            ->assertOk()
            ->assertJsonPath('data.working', true)
            ->assertJsonPath('data.sessions.0.name', 'Morning')
            ->assertJsonPath('data.sessions.0.start', '08:00')
            ->assertJsonPath('data.sessions.1.name', 'Afternoon')
            ->assertJsonPath('data.next.type', 'in')
            ->assertJsonPath('data.next.label', 'Clock In · Morning')
            ->assertJsonPath('data.next.open', true)
            ->assertJsonPath('data.locations.0.name', 'Main Office');
    }

    public function test_a_full_day_is_four_punches_graded_against_the_timetables(): void
    {
        ['staff' => $staff] = $this->company();
        $punch = function (string $time, array $extra = []) use ($staff) {
            $this->at("2026-12-02 {$time}");

            return $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office'] + $extra);
        };

        $punch('07:52')->assertCreated()->assertJsonPath('punch.type', 'in')->assertJsonPath('punch.status', 'normal')
            ->assertJsonPath('punch.session', 'Morning')->assertJsonPath('punch.location', 'Main Office')->assertJsonPath('punch.verified_by', 'gps');
        $punch('12:01')->assertCreated()->assertJsonPath('punch.type', 'out')->assertJsonPath('punch.status', 'normal');
        $punch('13:15', ['note' => 'Traffic'])->assertCreated()->assertJsonPath('punch.type', 'in')->assertJsonPath('punch.session', 'Afternoon')
            ->assertJsonPath('punch.status', 'late')->assertJsonPath('punch.offset_minutes', 15);
        $punch('16:40')->assertCreated()->assertJsonPath('punch.type', 'out')->assertJsonPath('punch.status', 'early')
            ->assertJsonPath('today.next', null);
        $punch('17:30')->assertStatus(409)->assertJsonPath('error', 'NOTHING_TO_PUNCH');

        $this->assertSame(4, AttendancePunch::query()->count());
    }

    public function test_clock_in_is_refused_outside_the_area_or_with_untrustworthy_gps(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 07:55');
        $api = $this->actingAsTenantUser($staff);

        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 400))->assertUnprocessable()->assertJsonPath('error', 'OUTSIDE_AREA');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['mocked' => true]))->assertJsonPath('error', 'MOCK_LOCATION');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['accuracy' => 300]))->assertJsonPath('error', 'LOW_ACCURACY');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['timestamp' => now()->subMinutes(10)->getTimestampMs()]))->assertJsonPath('error', 'STALE_LOCATION');
        $api->postJson('/api/v1/attendance/punch', [])->assertJsonPath('error', 'LOCATION_REQUIRED');
        $this->assertSame(0, AttendancePunch::query()->count());
    }

    public function test_office_wifi_ip_is_accepted_without_gps_when_the_company_allows_it(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 07:55');

        $this->actingAsTenantUser($staff)->withServerVariables(['REMOTE_ADDR' => '203.0.113.42'])
            ->postJson('/api/v1/attendance/punch', ['mode' => 'office'])
            ->assertCreated()->assertJsonPath('punch.verified_by', 'ip');
    }

    public function test_the_same_punch_cannot_be_recorded_twice_and_the_server_seen_ip_is_stored(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 07:55');
        $api = $this->actingAsTenantUser($staff)->withServerVariables(['REMOTE_ADDR' => '198.51.100.7']);

        $tap = fn () => $api->postJson('/api/v1/attendance/punch', $this->gps(5, 5, ['ip' => '10.9.9.9', 'expected_type' => 'in', 'expected_timetable_id' => Timetable::query()->where('name', 'Morning')->value('id')]));

        $tap()->assertCreated();
        $punch = AttendancePunch::query()->sole();
        // The address the server saw, never one the phone claims.
        $this->assertSame('198.51.100.7', $punch->ip);
        $this->assertNotNull($punch->latitude);
        $this->assertNotNull($punch->accuracy);

        // A second tap (double tap, or a second phone) is refused instead of recording another punch.
        $tap()->assertStatus(409)->assertJsonPath('error', 'ALREADY_PUNCHED')->assertJsonPath('message', 'You already clocked in at 7:55 AM.');
        $this->assertSame(1, AttendancePunch::query()->count());

        // The database refuses a second clock-in for the same session even if a request slipped through.
        $this->expectException(UniqueConstraintViolationException::class);
        AttendancePunch::query()->create(['user_id' => $staff->id, 'work_date' => $punch->work_date, 'timetable_id' => $punch->timetable_id, 'type' => 'in', 'punched_at' => now()]);
    }

    public function test_qr_mode_needs_the_entrance_qr_code(): void
    {
        ['staff' => $staff, 'office' => $office, 'admin' => $admin] = $this->company();
        Setting::query()->updateOrCreate(['key' => 'checkin_verification'], ['value' => 'qr']);
        $payload = $this->actingAsTenantUser($admin)->getJson("/api/v1/locations/{$office->id}/qr")->assertOk()->json('payload');
        $this->at('2026-12-02 07:55');
        $api = $this->actingAsTenantUser($staff);

        $api->postJson('/api/v1/attendance/punch', $this->gps())->assertJsonPath('error', 'QR_REQUIRED');
        $api->postJson('/api/v1/attendance/punch', $this->gps() + ['qr' => 'khatt:1:forged'])->assertJsonPath('error', 'QR_INVALID');
        $api->postJson('/api/v1/attendance/punch', $this->gps() + ['qr' => $payload])->assertCreated()->assertJsonPath('punch.verified_by', 'qr');
    }

    public function test_remote_work_accepts_any_place_with_genuine_gps_but_respects_allowed_modes(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 07:55');

        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps(0, 9000) + ['mode' => 'remote'])
            ->assertCreated()->assertJsonPath('punch.location', null);

        $staff->update(['attendance_rules' => ['allowed_modes' => ['office']]]);
        $this->at('2026-12-02 12:05');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps(0, 9000) + ['mode' => 'field'])
            ->assertForbidden()->assertJsonPath('error', 'MODE_NOT_ALLOWED');
    }

    public function test_clock_in_opens_one_hour_before_the_session(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 06:30');

        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertStatus(409)->assertJsonPath('error', 'NOT_OPEN_YET');
    }

    public function test_missing_the_morning_still_lets_you_clock_in_for_the_afternoon(): void
    {
        ['staff' => $staff] = $this->company();
        $this->at('2026-12-02 13:02');

        $this->actingAsTenantUser($staff)->getJson('/api/v1/attendance/today')
            ->assertJsonPath('data.next.label', 'Clock In · Afternoon');
    }

    public function test_a_repeated_clock_in_or_out_on_a_day_without_sessions_is_refused(): void
    {
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);

        $this->at('2026-12-05 09:00');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['expected_type' => 'in']))->assertCreated()->assertJsonPath('punch.type', 'in');
        // A second tap on the same Clock In button does not turn into a clock-out.
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['expected_type' => 'in']))
            ->assertStatus(409)->assertJsonPath('error', 'ALREADY_PUNCHED')->assertJsonPath('message', 'You already clocked in at 9:00 AM.');

        $this->at('2026-12-05 11:30');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['expected_type' => 'out']))->assertCreated()->assertJsonPath('punch.type', 'out');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 0, ['expected_type' => 'out']))
            ->assertStatus(409)->assertJsonPath('error', 'ALREADY_PUNCHED')->assertJsonPath('message', 'You already clocked out at 11:30 AM.');

        $this->assertSame(2, AttendancePunch::query()->count());
    }

    public function test_weekends_and_holidays_are_rest_days_but_work_can_still_be_recorded(): void
    {
        ['staff' => $staff] = $this->company();
        Holiday::query()->create(['date' => '2026-12-31', 'name' => 'Company Year-End']);

        $this->at('2026-12-05 09:00');
        $this->actingAsTenantUser($staff)->getJson('/api/v1/attendance/today')
            ->assertJsonPath('data.working', false)->assertJsonPath('data.reason', 'weekend');

        $this->at('2026-12-31 09:00');
        $this->actingAsTenantUser($staff)->getJson('/api/v1/attendance/today')
            ->assertJsonPath('data.reason', 'holiday')->assertJsonPath('data.holiday', 'Company Year-End');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertCreated()->assertJsonPath('punch.status', 'rest_day');
    }

    public function test_a_late_check_in_asks_why_and_alerts_the_supervisor_on_their_phone(): void
    {
        $this->withoutDefer();
        Http::preventStrayRequests();
        Http::fake(['exp.host/*' => Http::response(['data' => [['status' => 'ok', 'id' => 'ticket-1']]])]);
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        DeviceToken::query()->create(['user_id' => $supervisor->id, 'token' => 'ExponentPushToken[supervisor-phone]', 'platform' => 'android']);
        $api = $this->actingAsTenantUser($staff);

        // 08:05 is inside the grace period: no reason needed.
        $this->at('2026-12-02 08:05');
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.next.requires_reason', false)->assertJsonPath('data.next.late_minutes', 0);

        $this->at('2026-12-02 08:25');
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.next.requires_reason', true)->assertJsonPath('data.next.late_minutes', 25);
        $api->postJson('/api/v1/attendance/punch', $this->gps())->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');
        $this->assertSame(0, $supervisor->notifications()->count());

        $api->postJson('/api/v1/attendance/punch', $this->gps() + ['note' => 'Flat tyre'])->assertCreated()
            ->assertJsonPath('punch.status', 'late')->assertJsonPath('punch.offset_minutes', 25);

        $alert = $supervisor->notifications()->sole();
        $this->assertSame('attendance.late_in', $alert->type);
        $this->assertSame('Sokha Kim clocked in 25 min late', $alert->data['title']);
        $this->assertSame('Reason: Flat tyre', $alert->data['body']);
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'exp.host')
            && $r[0]['to'] === 'ExponentPushToken[supervisor-phone]'
            && $r[0]['title'] === 'Sokha Kim clocked in 25 min late');
    }

    public static function cutoffCases(): array
    {
        return [
            // Clocking in after the start plus grace always asks why, inside the window or after it.
            ['in', '17:29', true], ['in', '17:30', true], ['in', '17:31', true],
            ['out', '17:29', false], ['out', '17:30', false], ['out', '17:31', true],
        ];
    }

    #[DataProvider('cutoffCases')]
    public function test_late_reason_is_required_strictly_after_the_cutoff(string $type, string $time, bool $late): void
    {
        ['staff' => $staff] = $this->company();
        $session = Timetable::query()->where('name', 'Afternoon')->firstOrFail();
        $session->update(['checkout_closes_after' => 30]);
        $api = $this->actingAsTenantUser($staff);
        if ($type === 'out') {
            $this->at('2026-12-02 13:00');
            $api->postJson('/api/v1/attendance/punch', $this->gps() + [
                'expected_type' => 'in', 'expected_timetable_id' => $session->id,
            ])->assertCreated();
        }

        $this->at("2026-12-02 {$time}");
        $fields = $this->gps() + ['expected_type' => $type, 'expected_timetable_id' => $session->id];
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.next.requires_reason', $late);
        if ($late) {
            $api->postJson('/api/v1/attendance/punch', $fields)->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');
            $api->postJson('/api/v1/attendance/punch', $fields + ['note' => '  '])->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');
            $api->postJson('/api/v1/attendance/punch', $fields + ['note' => "\u{00A0}"])->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');
        }
        $response = $api->postJson('/api/v1/attendance/punch', $fields + ($late ? ['note' => '  Traffic  '] : []))->assertCreated();
        if ($late) {
            $response->assertJsonPath('punch.status', 'late');
        }
        $saved = AttendancePunch::query()->where('type', $type)->sole();
        $this->assertSame($late ? 'Traffic' : null, $saved->note);
        $this->assertSame(now()->getTimestamp(), $saved->punched_at->getTimestamp());
        $report = $api->getJson('/api/v1/attendance/history?month=2026-12')->assertOk()->json('data.1.punches');
        $this->assertSame($late ? 'Traffic' : null, collect($report)->firstWhere('type', $type)['reason']);
    }

    public function test_assigned_remote_mode_is_saved_and_history_is_scoped_to_the_employee(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['attendance_rules' => ['allowed_modes' => ['remote']]]);
        $this->at('2026-12-02 08:00');
        $api = $this->actingAsTenantUser($staff);
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.rules.assigned_mode', 'remote');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 9000))->assertCreated();
        $this->assertSame('remote', AttendancePunch::query()->sole()->mode->value);
        $api->getJson('/api/v1/attendance/history?month=2026-12')->assertJsonPath('data.1.punches.0.mode', 'remote');
        $this->actingAsTenantUser($admin)->getJson('/api/v1/attendance/history?month=2026-12')
            ->assertJsonPath('data.1.punches', []);
    }

    public function test_check_in_from_anywhere_still_applies_to_office_only_staff(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['attendance_rules' => ['allowed_modes' => ['office'], 'location_exempt' => true]]);
        $this->at('2026-12-02 08:00');

        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps(0, 9000))
            ->assertCreated()->assertJsonPath('punch.verified_by', 'exempt');
        $this->assertSame('office', AttendancePunch::query()->sole()->mode->value);
    }

    public function test_assigned_office_requires_geofence_even_on_office_wifi(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['attendance_rules' => ['allowed_modes' => ['office']]]);
        $this->at('2026-12-02 08:00');
        $api = $this->actingAsTenantUser($staff)->withServerVariables(['REMOTE_ADDR' => '203.0.113.42']);
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.rules.assigned_mode', 'office');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 400))->assertUnprocessable()->assertJsonPath('error', 'OUTSIDE_AREA');
        $api->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated()->assertJsonPath('punch.verified_by', 'gps');
        $this->assertSame('office', AttendancePunch::query()->sole()->mode->value);

        $staff->update(['attendance_rules' => ['allowed_modes' => ['field']]]);
        $api->getJson('/api/v1/attendance/today')->assertJsonPath('data.rules.assigned_mode', 'field');
        $api->postJson('/api/v1/attendance/punch', $this->gps(0, 400) + ['expected_type' => 'out', 'expected_timetable_id' => Timetable::query()->where('name', 'Morning')->value('id')])->assertCreated();
        $this->assertSame('field', AttendancePunch::query()->where('type', 'out')->sole()->mode->value);
    }

    public function test_a_selfie_is_required_and_stored_when_the_company_turns_it_on(): void
    {
        ['staff' => $staff] = $this->company();
        Setting::query()->updateOrCreate(['key' => 'require_selfie'], ['value' => true]);
        $this->at('2026-12-02 07:55');
        $api = $this->actingAsTenantUser($staff);

        $api->postJson('/api/v1/attendance/punch', $this->gps())->assertJsonPath('error', 'SELFIE_REQUIRED');
        $api->post('/api/v1/attendance/punch', $this->gps() + ['selfie' => UploadedFile::fake()->image('me.jpg')], ['Accept' => 'application/json'])
            ->assertCreated();
        $this->assertNotNull(AttendancePunch::query()->first()->selfie_path);
    }
}
