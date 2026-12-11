<?php

namespace Tests\Feature;

use App\Auth\TokenIssuer;
use App\Models\PlatformAuditEntry;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use Tests\TestCase;

/**
 * The owner portal's users: the owner manages them; sub-admins create and look after
 * companies within what they were given, and can never touch the owner or themselves.
 */
class PlatformUsersTest extends TestCase
{
    private function owner(): SuperAdmin
    {
        return SuperAdmin::query()->create(['name' => 'Platform Owner', 'email' => 'owner@platform.test', 'password' => 'owner-pass-1', 'role' => 'owner', 'all_tenants' => true]);
    }

    private function as(SuperAdmin $user): static
    {
        return $this->withToken($this->app->make(TokenIssuer::class)->forSuperAdmin($user, 'web', null, null)['access_token']);
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    private function subAdmin(SuperAdmin $owner, array $extra = []): SuperAdmin
    {
        $id = $this->as($owner)->postJson('/api/v1/central/users', ['name' => 'Sophal Sub', 'email' => 'sub@platform.test', 'role' => 'sub_admin', 'password' => 'sub-admin-pass-1'] + $extra)
            ->assertCreated()->json('data.id');

        return SuperAdmin::query()->findOrFail($id);
    }

    public function test_the_owner_adds_users_and_assigns_roles_and_permissions(): void
    {
        $owner = $this->owner();
        $api = $this->as($owner);

        $created = $api->postJson('/api/v1/central/users', ['name' => 'Sophal Sub', 'email' => 'Sub@Platform.test', 'role' => 'sub_admin'])->assertCreated()
            ->assertJsonPath('data.role', 'sub_admin')->assertJsonPath('data.status', 'active')->assertJsonPath('data.all_tenants', false)
            ->assertJsonPath('data.permissions', ['tenants.view', 'tenants.create']);
        $password = $created->json('password');
        $this->assertIsString($password);
        $this->assertGreaterThanOrEqual(14, strlen($password));
        $id = $created->json('data.id');

        // The new user signs in with the password shown once.
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'sub@platform.test', 'password' => $password])->assertOk()
            ->assertJsonPath('user.platform_role', 'sub_admin')->assertJsonPath('user.permissions', ['tenants.view', 'tenants.create']);

        $tenant = $this->createTenant()['tenant'];
        $api->patchJson("/api/v1/central/users/{$id}", ['permissions' => ['tenants.view', 'tenants.update', 'audit.view', 'users.manage'], 'tenant_ids' => [$tenant->id]])
            ->assertUnprocessable()->assertJsonValidationErrors('permissions.3');
        $api->patchJson("/api/v1/central/users/{$id}", ['name' => 'Sophal Chea', 'permissions' => ['tenants.view', 'tenants.update', 'audit.view'], 'tenant_ids' => [$tenant->id]])->assertOk()
            ->assertJsonPath('data.name', 'Sophal Chea')->assertJsonPath('data.permissions', ['tenants.view', 'tenants.update', 'audit.view'])
            ->assertJsonPath('data.tenants.0.code', $tenant->code);

        $api->getJson('/api/v1/central/users')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.role', 'owner')->assertJsonPath('data.1.email', 'sub@platform.test')
            ->assertJsonMissingPath('data.0.password');
        $this->assertSame(
            ['platform_user.created', 'platform_user.updated'],
            PlatformAuditEntry::query()->orderBy('id')->pluck('action')->all(),
        );
    }

    public function test_switching_a_user_off_signs_them_out_and_keeps_them_out(): void
    {
        $owner = $this->owner();
        $sub = $this->subAdmin($owner);
        $session = $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'sub@platform.test', 'password' => 'sub-admin-pass-1'])->assertOk();

        $this->as($owner)->patchJson("/api/v1/central/users/{$sub->id}", ['status' => 'inactive'])->assertOk()->assertJsonPath('data.status', 'inactive');
        $this->flushHeaders();
        $this->withToken($session->json('access_token'))->getJson('/api/v1/central/tenants')->assertUnauthorized();
        $this->flushHeaders();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $session->json('refresh_token')])->assertStatus(422);
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'sub@platform.test', 'password' => 'sub-admin-pass-1'])
            ->assertForbidden()->assertJsonPath('error', 'account_disabled');

        $this->as($owner)->patchJson("/api/v1/central/users/{$sub->id}", ['status' => 'active'])->assertOk();
        $this->flushHeaders();
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'username' => 'sub@platform.test', 'password' => 'sub-admin-pass-1'])->assertOk();
    }

    public function test_a_sub_admin_creates_companies_and_sees_only_theirs(): void
    {
        $owner = $this->owner();
        $other = $this->as($owner)->postJson('/api/v1/central/tenants', ['name' => 'Mekong Logistics', 'code' => 'mekong'])->assertCreated()->json('data.id');
        $sub = $this->subAdmin($owner);
        $api = $this->as($sub);

        $mine = $api->postJson('/api/v1/central/tenants', ['name' => 'Angkor Trading', 'code' => 'angkor'])->assertCreated()->json('data.id');
        $api->getJson('/api/v1/central/tenants')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.code', 'angkor');
        $api->getJson("/api/v1/central/tenants/{$mine}")->assertOk();
        $api->getJson("/api/v1/central/tenants/{$other}")->assertForbidden();

        // Not given: changing, suspending or resetting companies, the log, monitoring, users.
        $api->patchJson("/api/v1/central/tenants/{$mine}", ['name' => 'Renamed'])->assertForbidden();
        $api->postJson("/api/v1/central/tenants/{$mine}/suspend")->assertForbidden();
        $api->postJson("/api/v1/central/tenants/{$mine}/reset-admin-password")->assertForbidden();
        $api->postJson("/api/v1/central/tenants/{$mine}/reset-data", ['scope' => 'attendance', 'confirm' => 'angkor'])->assertForbidden();
        $api->getJson('/api/v1/central/audit-log')->assertForbidden();
        $api->getJson('/api/v1/central/monitoring')->assertForbidden();
        $api->getJson('/api/v1/central/users')->assertForbidden();

        // Given "change companies": only their own.
        $sub->update(['permissions' => ['tenants.view', 'tenants.update', 'audit.view', 'monitoring.view']]);
        $api->patchJson("/api/v1/central/tenants/{$mine}", ['name' => 'Angkor Trading Co'])->assertOk();
        $api->postJson("/api/v1/central/tenants/{$other}/suspend")->assertForbidden();
        $this->assertSame(Tenant::STATUS_ACTIVE, Tenant::query()->findOrFail($other)->status);
        $api->getJson('/api/v1/central/audit-log')->assertOk()->assertJsonMissing(['tenant_id' => $other])->assertJsonMissing(['action' => 'platform_user.created']);
        $api->getJson('/api/v1/central/monitoring?fresh=1')->assertOk()->assertJsonCount(1, 'companies')->assertJsonPath('companies.0.code', 'angkor');
    }

    public function test_a_sub_admin_can_never_change_the_owner_or_raise_themselves(): void
    {
        $owner = $this->owner();
        $sub = $this->subAdmin($owner, ['permissions' => ['tenants.view', 'tenants.create', 'tenants.update', 'tenants.admin_passwords', 'tenants.reset_data', 'audit.view', 'monitoring.view'], 'all_tenants' => true]);
        $api = $this->as($sub);

        $api->patchJson("/api/v1/central/users/{$owner->id}", ['email' => 'mine@platform.test'])->assertForbidden();
        $api->patchJson("/api/v1/central/users/{$owner->id}", ['status' => 'inactive'])->assertForbidden();
        $api->postJson("/api/v1/central/users/{$owner->id}/reset-password")->assertForbidden();
        $api->patchJson("/api/v1/central/users/{$sub->id}", ['role' => 'owner'])->assertForbidden();
        $api->patchJson("/api/v1/central/users/{$sub->id}", ['permissions' => ['users.manage']])->assertForbidden();
        $api->postJson('/api/v1/central/users', ['name' => 'Another', 'email' => 'another@platform.test', 'role' => 'owner'])->assertForbidden();
        // Changing their own password does not change what they may do.
        $api->postJson('/api/v1/me/password', ['current_password' => 'sub-admin-pass-1', 'password' => 'new-sub-pass-22', 'password_confirmation' => 'new-sub-pass-22'])->assertOk();

        $owner->refresh();
        $sub->refresh();
        $this->assertSame('owner@platform.test', $owner->email);
        $this->assertTrue($owner->isOwner() && $owner->isActive());
        $this->assertFalse($sub->isOwner());
        $this->assertNotContains('users.manage', $sub->platformPermissions());
        $this->assertSame(1, SuperAdmin::query()->count() - 1);
    }

    public function test_the_last_owner_stays_and_nobody_switches_themselves_off(): void
    {
        $owner = $this->owner();
        $api = $this->as($owner);

        $api->patchJson("/api/v1/central/users/{$owner->id}", ['status' => 'inactive'])->assertUnprocessable()->assertJsonPath('error', 'CANNOT_CHANGE_SELF');
        $api->patchJson("/api/v1/central/users/{$owner->id}", ['role' => 'sub_admin'])->assertUnprocessable()->assertJsonPath('error', 'CANNOT_CHANGE_SELF');
        $api->patchJson("/api/v1/central/users/{$owner->id}", ['name' => 'Main Owner'])->assertOk();

        $second = $api->postJson('/api/v1/central/users', ['name' => 'Co Owner', 'email' => 'co@platform.test', 'role' => 'owner'])->assertCreated()
            ->assertJsonPath('data.all_tenants', true)->json('data.id');
        $api->patchJson("/api/v1/central/users/{$second}", ['role' => 'sub_admin'])->assertOk()->assertJsonPath('data.role', 'sub_admin')
            ->assertJsonPath('data.all_tenants', false)->assertJsonPath('data.permissions', ['tenants.view', 'tenants.create']);
        $api->postJson('/api/v1/central/users', ['name' => 'Dup', 'email' => 'CO@platform.test', 'role' => 'sub_admin'])->assertUnprocessable()->assertJsonValidationErrors('email');
    }

    public function test_company_accounts_cannot_reach_the_owner_portal(): void
    {
        ['admin' => $admin] = $this->company();
        $api = $this->actingAsTenantUser($admin, client: 'web');

        $api->getJson('/api/v1/central/users')->assertForbidden();
        $api->postJson('/api/v1/central/tenants', ['name' => 'X', 'code' => 'xco'])->assertForbidden();
        $this->flushHeaders();
        $this->getJson('/api/v1/central/users')->assertUnauthorized();
    }
}
