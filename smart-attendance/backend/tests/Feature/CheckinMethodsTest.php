<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\Location;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * HR can accept several ways of proving someone is at the office (GPS, office
 * Wi-Fi / IP, QR poster): any one of them, or all of them together.
 */
class CheckinMethodsTest extends TestCase
{
    private const OFFICE_IP = '203.0.113.42';

    private const HOME_IP = '198.51.100.7';

    /**
     * @return array{staff: User, admin: User, qr: string}
     */
    private function setUpMethods(array $methods, bool $all = false): array
    {
        ['staff' => $staff, 'admin' => $admin, 'office' => $office] = $this->company();
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['checkin_methods' => $methods, 'checkin_require_all' => $all])->assertOk();
        $qr = $this->actingAsTenantUser($admin)->getJson("/api/v1/locations/{$office->id}/qr")->assertOk()->json('payload');
        $this->at('2026-12-02 07:55');

        return ['staff' => $staff, 'admin' => $admin, 'qr' => $qr];
    }

    private function punch(User $staff, string $ip, array $body): TestResponse
    {
        return $this->actingAsTenantUser($staff)->withServerVariables(['REMOTE_ADDR' => $ip])->postJson('/api/v1/attendance/punch', $body + ['mode' => 'office']);
    }

    public function test_settings_show_the_ticked_methods_and_keep_older_apps_in_step(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        // A company that only ever had the single choice sees it as ticked methods.
        $api->getJson('/api/v1/settings')->assertJsonPath('data.checkin_methods', ['gps', 'ip'])->assertJsonPath('data.checkin_require_all', false)
            ->assertJsonPath('data.checkin_verification', 'gps_or_ip');

        $api->putJson('/api/v1/settings', ['checkin_methods' => ['qr', 'gps'], 'checkin_require_all' => false])->assertOk()
            ->assertJsonPath('data.checkin_methods', ['gps', 'qr'])->assertJsonPath('data.checkin_verification', 'gps');
        $this->actingAsTenantUser($staff)->getJson('/api/v1/attendance/today')
            ->assertJsonPath('data.rules.methods', ['gps', 'qr'])->assertJsonPath('data.rules.require_all', false)->assertJsonPath('data.rules.verification', 'gps');

        $api = $this->actingAsTenantUser($admin);
        $api->putJson('/api/v1/settings', ['checkin_methods' => ['gps', 'ip', 'qr'], 'checkin_require_all' => true])
            ->assertJsonPath('data.checkin_require_all', true)->assertJsonPath('data.checkin_verification', 'qr');
        // One method can't be "all of them".
        $api->putJson('/api/v1/settings', ['checkin_methods' => ['ip'], 'checkin_require_all' => true])->assertJsonPath('data.checkin_require_all', false)
            ->assertJsonPath('data.checkin_verification', 'ip');

        $api->putJson('/api/v1/settings', ['checkin_methods' => []])->assertStatus(422);
        $api->putJson('/api/v1/settings', ['checkin_methods' => ['face']])->assertStatus(422);

        // An older client that sends the single choice still works.
        $api->putJson('/api/v1/settings', ['checkin_verification' => 'gps_and_ip'])->assertOk()
            ->assertJsonPath('data.checkin_methods', ['gps', 'ip'])->assertJsonPath('data.checkin_require_all', true);
    }

    public function test_any_one_method_is_enough_wifi_or_qr(): void
    {
        ['staff' => $staff, 'qr' => $qr] = $this->setUpMethods(['ip', 'qr']);

        $this->punch($staff, self::HOME_IP, $this->gps())->assertStatus(422)->assertJsonPath('error', 'QR_REQUIRED');
        $this->punch($staff, self::HOME_IP, ['qr' => 'khatt:1:forged'])->assertJsonPath('error', 'QR_INVALID');
        $this->punch($staff, self::OFFICE_IP, [])->assertCreated()->assertJsonPath('punch.verified_by', 'ip');

        $this->at('2026-12-02 12:00');
        $this->punch($staff, self::HOME_IP, ['qr' => $qr])->assertCreated()->assertJsonPath('punch.verified_by', 'qr');
    }

    public function test_any_one_method_is_enough_gps_or_qr(): void
    {
        ['staff' => $staff, 'qr' => $qr] = $this->setUpMethods(['gps', 'qr']);

        // The office Wi-Fi is not one of the ticked methods.
        $this->punch($staff, self::OFFICE_IP, [])->assertJsonPath('error', 'LOCATION_REQUIRED');
        $this->punch($staff, self::HOME_IP, $this->gps(5000, 5000))->assertJsonPath('error', 'OUTSIDE_AREA');
        // Too far for GPS, but the QR code at the entrance was scanned.
        $this->punch($staff, self::HOME_IP, $this->gps(5000, 5000) + ['qr' => $qr])->assertCreated()->assertJsonPath('punch.verified_by', 'qr');
    }

    public function test_all_ticked_methods_are_needed_at_the_same_site(): void
    {
        ['staff' => $staff, 'qr' => $qr] = $this->setUpMethods(['gps', 'ip', 'qr'], all: true);

        $this->punch($staff, self::OFFICE_IP, ['qr' => $qr])->assertJsonPath('error', 'LOCATION_REQUIRED');
        $this->punch($staff, self::HOME_IP, $this->gps() + ['qr' => $qr])->assertJsonPath('error', 'IP_NOT_ALLOWED');
        $this->punch($staff, self::OFFICE_IP, $this->gps())->assertJsonPath('error', 'QR_REQUIRED');

        // A QR code from another site does not count, even with the right GPS and Wi-Fi.
        $other = Location::query()->create(['name' => 'Warehouse', 'kind' => 'circle', 'latitude' => 11.6, 'longitude' => 104.9, 'radius_meters' => 100, 'active' => true, 'qr_secret' => 'other-secret']);
        $this->punch($staff, self::OFFICE_IP, $this->gps() + ['qr' => $other->qrPayload()])->assertJsonPath('error', 'QR_INVALID');

        $this->punch($staff, self::OFFICE_IP, $this->gps() + ['qr' => $qr])->assertCreated()->assertJsonPath('punch.verified_by', 'gps+ip+qr');
        $this->assertSame(1, AttendancePunch::query()->count());
    }
}
