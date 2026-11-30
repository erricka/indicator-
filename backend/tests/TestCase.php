<?php

namespace Tests;

use App\Auth\TokenIssuer;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantManager;
use App\Tenancy\TenantProvisioner;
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
        foreach (['refresh_tokens', 'super_admins', 'tenants'] as $table) {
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
     * Sends requests with a real signed access token for this company user.
     */
    protected function actingAsTenantUser(User $user, ?Tenant $tenant = null): static
    {
        $manager = $this->app->make(TenantManager::class);
        $tenant ??= $manager->tenant();
        $manager->initialize($tenant);
        $tokens = $this->app->make(TokenIssuer::class)->forTenantUser($tenant, $user, 'web', null, null);

        return $this->withToken($tokens['access_token']);
    }

    protected function actingAsSuperAdmin(): static
    {
        $admin = SuperAdmin::query()->create(['name' => 'Platform Owner', 'email' => 'owner@platform.test', 'password' => 'owner-pass-1']);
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
