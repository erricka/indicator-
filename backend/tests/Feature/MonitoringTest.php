<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\DeviceToken;
use App\Notifications\AppNotification;
use App\Tenancy\TenantDatabase;
use App\Tenancy\TenantManager;
use Illuminate\Support\Facades\Http;
use Mockery\MockInterface;
use RuntimeException;
use Tests\TestCase;

class MonitoringTest extends TestCase
{
    public function test_the_platform_owner_sees_each_companys_size_use_and_push_delivery(): void
    {
        ['tenant' => $acme, 'staff' => $staff] = $this->company();
        $this->at('2026-12-02 08:30');
        AttendancePunch::query()->create([
            'user_id' => $staff->id, 'work_date' => '2026-12-02', 'type' => 'in', 'punched_at' => now(),
            'status' => 'normal', 'offset_minutes' => 0, 'mode' => 'office', 'source' => 'app', 'verified_by' => 'gps',
        ]);
        DeviceToken::query()->create(['user_id' => $staff->id, 'token' => 'ExponentPushToken[ok]', 'platform' => 'ios']);
        DeviceToken::query()->create(['user_id' => $staff->id, 'token' => 'ExponentPushToken[gone]', 'platform' => 'android']);
        $this->withoutDefer();   // push messages are normally sent after the response
        Http::fake(['exp.host/*' => Http::response(['data' => [
            ['status' => 'ok', 'id' => 'a'],
            ['status' => 'error', 'details' => ['error' => 'DeviceNotRegistered']],
        ]])]);
        $staff->notify(new AppNotification('announcement', 'Hello', 'Team lunch at noon'));
        $this->createTenant(['name' => 'Bayon Ltd', 'code' => 'bayon']);

        $data = $this->actingAsSuperAdmin()->getJson('/api/v1/central/monitoring?fresh=1')->assertOk();

        $acmeRow = collect($data->json('companies'))->firstWhere('code', 'acme');
        $this->assertSame(3, $acmeRow['employees']);   // admin, supervisor, staff
        $this->assertSame(1, $acmeRow['checkins_today']);
        $this->assertSame(1, $acmeRow['devices']);     // the token Expo reported gone was removed
        $this->assertSame(['sent' => 1, 'failed' => 1, 'gone' => 1], $acmeRow['push']);
        $this->assertGreaterThan(0, $acmeRow['database_mb']);
        $this->assertNotNull($acmeRow['last_activity']);
        $this->assertSame($acme->id, $acmeRow['id']);
        $data->assertJsonPath('totals.companies', 2)->assertJsonPath('totals.push_sent_7d', 1)->assertJsonPath('totals.checkins_today', 1);
        $this->assertGreaterThan(0, $data->json('totals.central_mb'));
    }

    public function test_failed_company_setups_are_listed(): void
    {
        $this->partialMock(TenantDatabase::class, function (MockInterface $mock) {
            $mock->shouldReceive('migrate')->once()->andThrow(new RuntimeException('disk full'));
        });
        $api = $this->actingAsSuperAdmin();
        $api->postJson('/api/v1/central/tenants', ['name' => 'Broken Co', 'code' => 'broken'])->assertServerError();

        $api->getJson('/api/v1/central/monitoring?fresh=1')->assertOk()
            ->assertJsonPath('totals.failed_setups', 1)
            ->assertJsonPath('failed_setups.0.code', 'broken')
            ->assertJsonPath('failed_setups.0.error', 'disk full')
            ->assertJsonPath('failed_setups.0.by', 'Platform Owner');
    }

    public function test_only_the_platform_owner_can_see_it(): void
    {
        ['admin' => $admin] = $this->company();
        $this->actingAsTenantUser($admin)->getJson('/api/v1/central/monitoring')->assertForbidden();
        $this->assertNotNull(app(TenantManager::class)->current());
    }
}
