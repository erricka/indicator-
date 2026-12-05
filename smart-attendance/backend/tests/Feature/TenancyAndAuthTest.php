<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantDatabase;
use App\Tenancy\TenantManager;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\DB;
use Mockery\MockInterface;
use RuntimeException;
use Tests\TestCase;

class TenancyAndAuthTest extends TestCase
{
    public function test_super_admin_creates_a_company_with_its_own_database(): void
    {
        $response = $this->actingAsSuperAdmin()->postJson('/api/v1/central/tenants', [
            'name' => 'KHCOLO Data Center',
            'code' => 'khcolo',
            'expires_at' => now()->addYear()->toDateString(),
        ]);

        // A new company gets three admin accounts with one-time passwords.
        $response->assertCreated()
            ->assertJsonPath('data.code', 'khcolo')
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.max_admins', 3)
            ->assertJsonCount(3, 'admins')
            ->assertJsonPath('admins.0.employee_code', 'ADMIN1')
            ->assertJsonPath('admins.2.employee_code', 'ADMIN3');
        $password = $response->json('admins.1.password');
        $this->assertIsString($password);

        $this->assertTrue(DB::connection('central')->table('pg_database')->where('datname', 'test_tenant_khcolo')->exists());

        $tenant = Tenant::query()->where('code', 'khcolo')->firstOrFail();
        $this->app->make(TenantManager::class)->initialize($tenant);
        $this->assertSame(4, DB::connection('tenant')->table('leave_types')->count());
        $this->assertSame(['Annual leave', 'Sick leave', 'Special leave', 'Unpaid leave'], DB::connection('tenant')->table('leave_types')->orderBy('position')->pluck('name')->all());
        $this->assertSame(2, DB::connection('tenant')->table('timetables')->count());

        $this->postJson('/api/v1/auth/token', [
            'grant_type' => 'password', 'company' => 'KHCOLO', 'username' => 'admin2', 'password' => $password,
        ])->assertOk()->assertJsonPath('user.must_change_password', true);
    }

    public function test_a_failed_database_setup_leaves_no_half_made_company_and_can_be_retried(): void
    {
        $this->partialMock(TenantDatabase::class, function (MockInterface $mock) {
            $mock->shouldReceive('migrate')->once()->andThrow(new RuntimeException('disk full'));
        });

        $this->actingAsSuperAdmin()->postJson('/api/v1/central/tenants', ['name' => 'Broken Co', 'code' => 'broken'])->assertServerError();

        $this->assertFalse(Tenant::query()->where('code', 'broken')->exists());
        $this->assertFalse(DB::connection('central')->table('pg_database')->where('datname', 'test_tenant_broken')->exists());

        // Once the cause is fixed, the same company code can be created again.
        $this->app->forgetInstance(TenantDatabase::class);
        $this->postJson('/api/v1/central/tenants', ['name' => 'Broken Co', 'code' => 'broken'])->assertCreated();
    }

    public function test_company_codes_must_be_unique_and_safe(): void
    {
        $this->createTenant(['code' => 'acme']);
        $this->actingAsSuperAdmin()
            ->postJson('/api/v1/central/tenants', ['name' => 'Again', 'code' => 'acme'])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->postJson('/api/v1/central/tenants', ['name' => 'Bad', 'code' => 'x"; drop'])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
    }

    public function test_staff_sign_in_with_company_code_and_employee_id_and_get_a_tenant_token(): void
    {
        ['tenant' => $tenant] = $this->createTenant();

        $response = $this->postJson('/api/v1/auth/token', [
            'grant_type' => 'password', 'company' => 'acme', 'username' => 'admin', 'password' => 'secret-pass-1', 'client' => 'mobile',
        ]);

        $response->assertOk()
            ->assertJsonPath('token_type', 'Bearer')
            ->assertJsonPath('user.employee_code', 'ADMIN')
            ->assertJsonPath('tenant.code', 'acme');
        [, $payload] = explode('.', $response->json('access_token'));
        $claims = json_decode(JWT::urlsafeB64Decode($payload), true);
        $this->assertSame($tenant->id, $claims['tid']);
        $this->assertSame('admin', $claims['role']);
        $this->assertStringStartsWith($tenant->id.'.', $response->json('refresh_token'));

        $this->withToken($response->json('access_token'))->getJson('/api/v1/me')
            ->assertOk()->assertJsonPath('user.name', 'Ada Admin')->assertJsonPath('tenant.code', 'acme');
    }

    public function test_wrong_credentials_are_rejected_without_revealing_which_part_was_wrong(): void
    {
        $this->createTenant();

        foreach ([['acme', 'ADMIN', 'nope'], ['acme', 'ghost', 'secret-pass-1'], ['nowhere', 'ADMIN', 'secret-pass-1']] as [$company, $user, $pass]) {
            $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => $company, 'username' => $user, 'password' => $pass])
                ->assertUnauthorized()
                ->assertJsonPath('error', 'invalid_grant')
                ->assertJsonPath('message', 'Company, employee ID or password is incorrect.');
        }
    }

    public function test_refresh_tokens_rotate_and_reuse_revokes_the_family(): void
    {
        $this->createTenant();
        $first = $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'secret-pass-1'])->json();

        $second = $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $first['refresh_token']]);
        $second->assertOk();
        $this->assertNotSame($first['refresh_token'], $second->json('refresh_token'));

        // Replaying the old token is treated as theft: it fails and kills the new one too.
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $first['refresh_token']])
            ->assertUnprocessable();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $second->json('refresh_token')])
            ->assertUnprocessable();
    }

    public function test_companies_are_isolated_from_each_other(): void
    {
        ['tenant' => $acme, 'admin' => $acmeAdmin] = $this->createTenant(['code' => 'acme']);
        $globex = $this->createTenant(['code' => 'globex', 'name' => 'Globex']);
        $manager = $this->app->make(TenantManager::class);

        $manager->initialize($globex['tenant']);
        User::query()->create(['employee_code' => 'G-1', 'name' => 'Globex Only', 'password' => 'x-password-1', 'role' => Role::Staff]);

        $manager->initialize($acme);
        $this->assertSame(0, User::query()->where('employee_code', 'G-1')->count());

        $this->actingAsTenantUser($acmeAdmin, $acme)->getJson('/api/v1/me')->assertJsonPath('tenant.code', 'acme');
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'G-1', 'password' => 'x-password-1'])
            ->assertUnauthorized();
    }

    public function test_signed_out_api_calls_get_401_even_without_a_json_accept_header(): void
    {
        $this->get('/api/v1/me')->assertUnauthorized()->assertJsonStructure(['message']);
    }

    public function test_suspended_companies_cannot_sign_in_and_existing_tokens_stop_working(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->createTenant();
        $this->actingAsTenantUser($admin, $tenant)->getJson('/api/v1/me')->assertOk();

        $this->actingAsSuperAdmin()->postJson("/api/v1/central/tenants/{$tenant->id}/suspend")->assertOk()->assertJsonPath('data.status', 'suspended');

        $this->app->make(TenantManager::class)->end();
        $this->actingAsTenantUser($admin, $tenant)->getJson('/api/v1/me')->assertUnauthorized();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'secret-pass-1'])
            ->assertForbidden()->assertJsonPath('error', 'account_suspended');
    }

    public function test_super_admin_resets_the_company_admin_password(): void
    {
        ['tenant' => $tenant] = $this->createTenant();

        $newPassword = $this->actingAsSuperAdmin()->postJson("/api/v1/central/tenants/{$tenant->id}/reset-admin-password")
            ->assertOk()->json('password');

        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'secret-pass-1'])->assertUnauthorized();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => $newPassword])
            ->assertOk()->assertJsonPath('user.must_change_password', true);
    }

    public function test_company_users_cannot_use_platform_routes(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->createTenant();

        $this->actingAsTenantUser($admin, $tenant)->getJson('/api/v1/central/tenants')->assertForbidden();
        $this->withoutToken()->getJson('/api/v1/central/tenants')->assertUnauthorized();
    }

    public function test_expired_subscriptions_block_sign_in(): void
    {
        ['tenant' => $tenant] = $this->createTenant();
        $this->actingAsSuperAdmin()->patchJson("/api/v1/central/tenants/{$tenant->id}", ['expires_at' => now()->subDay()->toDateString()])
            ->assertOk()->assertJsonPath('data.expired', true);

        $this->withoutToken()->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'secret-pass-1'])
            ->assertForbidden()->assertJsonPath('error', 'subscription_expired');
    }

    public function test_jwks_publishes_the_signing_key(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->createTenant();
        $token = $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'ADMIN', 'password' => 'secret-pass-1'])->json('access_token');
        $header = json_decode(JWT::urlsafeB64Decode(explode('.', $token)[0]), true);

        $this->get('/.well-known/jwks.json')->assertOk()
            ->assertJsonPath('keys.0.kty', 'RSA')
            ->assertJsonPath('keys.0.alg', 'RS256')
            ->assertJsonPath('keys.0.kid', $header['kid']);
        unset($tenant, $admin);
    }

    public function test_the_platform_owner_is_created_from_the_command_line_and_can_sign_in(): void
    {
        $this->artisan('platform:owner', ['email' => 'Owner@Example.com', '--password' => 'long-enough-pass'])
            ->expectsOutputToContain('Platform owner owner@example.com created.')
            ->assertSuccessful();

        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'owner@example.com', 'password' => 'long-enough-pass'])
            ->assertOk()->assertJsonPath('user.role', 'super_admin');

        $this->artisan('platform:owner', ['email' => 'owner@example.com'])
            ->expectsOutputToContain('Password reset for owner@example.com.')
            ->assertSuccessful();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'owner@example.com', 'password' => 'long-enough-pass'])
            ->assertUnauthorized();

        $this->artisan('platform:owner', ['email' => 'not-an-email', '--password' => 'short'])->assertFailed();
    }

    public function test_starting_a_server_creates_the_platform_owner_only_once(): void
    {
        // What the container does on every start when PLATFORM_OWNER_EMAIL is set.
        $start = fn (string $password) => $this->artisan('platform:owner', ['email' => 'owner@example.com', '--password' => $password, '--if-missing' => true])->assertSuccessful();
        $start('first-password-1');
        $start('another-password-2');   // a later start keeps the password the owner has

        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'owner@example.com', 'password' => 'first-password-1'])->assertOk();
        $this->assertSame(1, SuperAdmin::query()->count());
    }
}
