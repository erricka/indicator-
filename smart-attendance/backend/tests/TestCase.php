<?php

namespace Tests;

use App\Auth\TokenIssuer;
use App\Models\Department;
use App\Models\Location;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantManager;
use App\Tenancy\TenantProvisioner;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * Tests run against real Postgres: tenant provisioning creates databases.
 * The central test database is migrated once per run; a migrated template
 * database makes each new tenant a fast clone. Every tenant database a test
 * creates is dropped afterwards.
 */
abstract class TestCase extends BaseTestCase
{
    private static bool $prepared = false;

    protected function setUp(): void
    {
        parent::setUp();

        if (! self::$prepared) {
            $this->prepareDatabases();
            self::$prepared = true;
        }
        if (! is_file(config('jwt.key_path').'/private.pem')) {
            Artisan::call('jwt:keys');
        }
        foreach (['platform_audit_logs', 'platform_keys', 'refresh_tokens', 'super_admins', 'tenants'] as $table) {
            DB::connection('central')->table($table)->delete();
        }
    }

    protected function tearDown(): void
    {
        $this->app->make(TenantManager::class)->end();
        $this->dropTestTenantDatabases();
        parent::tearDown();
    }

    /**
     * Each test request is a fresh request: drop the user the guard resolved for
     * the previous one (PHP-FPM gets this for free; tests reuse one app).
     *
     * @param  array<string, mixed>  $parameters
     * @param  array<string, mixed>  $cookies
     * @param  array<string, mixed>  $files
     * @param  array<string, mixed>  $server
     */
    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    /**
     * @param  array<string, mixed>  $company
     * @return array{tenant: Tenant, admin: User, password: string}
     */
    protected function createTenant(array $company = []): array
    {
        $result = $this->app->make(TenantProvisioner::class)->create(
            array_merge(['name' => 'Acme Co', 'code' => 'acme'], $company),
            [['name' => 'Ada Admin', 'employee_code' => 'ADMIN', 'email' => 'admin@acme.test', 'password' => 'secret-pass-1']],
        );

        return ['tenant' => $result['tenant'], 'admin' => $result['admins'][0]['user'], 'password' => 'secret-pass-1'];
    }

    /**
     * Sends requests with a real signed access token for this company user, as the
     * installed phone app (the only place clocking in works) or, with `$client` "web",
     * the website.
     */
    protected function actingAsTenantUser(User $user, ?Tenant $tenant = null, string $client = 'app'): static
    {
        $manager = $this->app->make(TenantManager::class);
        $tenant ??= $manager->tenant();
        $manager->initialize($tenant);
        $tokens = $this->app->make(TokenIssuer::class)->forTenantUser($tenant, $user, $client, null, null);

        return $this->withToken($tokens['access_token']);
    }

    /**
     * A company with an office site, a department headed by a supervisor, and
     * a staff member in it — the usual starting point for attendance tests.
     *
     * @return array{tenant: Tenant, admin: User, office: Location, department: Department, supervisor: User, staff: User}
     */
    protected function company(): array
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->createTenant();
        $office = Location::query()->create([
            'name' => 'Main Office', 'code' => 'HQ', 'kind' => 'circle',
            'latitude' => 11.5564, 'longitude' => 104.9282, 'radius_meters' => 150,
            'ip_ranges' => ['203.0.113.0/24'], 'qr_secret' => 'test-qr-secret',
        ]);
        $hq = Department::query()->where('code', 'HQ')->firstOrFail();
        $department = Department::factory()->create(['name' => 'Operations', 'parent_id' => $hq->id]);
        $supervisor = User::factory()->supervisor()->create(['employee_code' => 'SUP-1', 'name' => 'Sam Supervisor', 'department_id' => $department->id]);
        $department->update(['head_user_id' => $supervisor->id]);
        $staff = User::factory()->create(['employee_code' => 'KH-0241', 'name' => 'Sokha Kim', 'department_id' => $department->id]);

        return compact('tenant', 'admin', 'office', 'department', 'supervisor', 'staff');
    }

    /**
     * A GPS reading `northM`/`eastM` metres from the office centre.
     *
     * @return array<string, mixed>
     */
    protected function gps(float $northM = 0, float $eastM = 0, array $extra = []): array
    {
        $lat = 11.5564 + $northM / 111320;
        $lng = 104.9282 + $eastM / (111320 * cos(deg2rad(11.5564)));

        return array_merge(['latitude' => $lat, 'longitude' => $lng, 'accuracy' => 8, 'mocked' => false, 'timestamp' => now()->getTimestampMs()], $extra);
    }

    /**
     * Freezes time at a local time in the company's timezone (Asia/Phnom_Penh).
     */
    protected function at(string $localDateTime): void
    {
        $this->travelTo(CarbonImmutable::parse($localDateTime, 'Asia/Phnom_Penh'));
    }

    protected function actingAsSuperAdmin(): static
    {
        $admin = SuperAdmin::query()->create(['name' => 'Platform Owner', 'email' => 'owner@platform.test', 'password' => 'owner-pass-1', 'role' => 'owner', 'all_tenants' => true]);
        $tokens = $this->app->make(TokenIssuer::class)->forSuperAdmin($admin, 'web', null, null);

        return $this->withToken($tokens['access_token']);
    }

    private function prepareDatabases(): void
    {
        $central = config('database.connections.central.database');
        $template = config('tenancy.template_database');
        $admin = DB::connection('central');

        // Connect to the maintenance database to (re)create the test databases.
        config(['database.connections.maintenance' => array_merge(config('database.connections.central'), ['database' => 'postgres'])]);
        $maintenance = DB::connection('maintenance');
        $exists = fn (string $db) => $maintenance->table('pg_database')->where('datname', $db)->exists();
        if (! $exists($central)) {
            $maintenance->statement('CREATE DATABASE "'.$central.'"');
        }
        DB::purge('central');
        Artisan::call('migrate:fresh', ['--database' => 'central', '--force' => true]);

        $maintenance->statement('DROP DATABASE IF EXISTS "'.$template.'" WITH (FORCE)');
        $maintenance->statement('CREATE DATABASE "'.$template.'"');
        config(['database.connections.tenant.database' => $template]);
        DB::purge('tenant');
        Artisan::call('migrate', ['--database' => 'tenant', '--path' => 'database/migrations/tenant', '--force' => true]);
        DB::purge('tenant');
        config(['database.connections.tenant.database' => null]);
        DB::purge('maintenance');
        unset($admin);
    }

    private function dropTestTenantDatabases(): void
    {
        $prefix = config('tenancy.database_prefix');
        $template = config('tenancy.template_database');
        $names = DB::connection('central')->table('pg_database')
            ->where('datname', 'like', $prefix.'%')
            ->where('datname', '!=', $template)
            ->pluck('datname');
        foreach ($names as $name) {
            DB::connection('central')->statement('DROP DATABASE IF EXISTS "'.$name.'" WITH (FORCE)');
        }
    }
}
