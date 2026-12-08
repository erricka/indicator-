<?php

namespace Tests\Feature;

use App\Auth\TokenIssuer;
use App\Enums\Role;
use App\Models\User;
use App\Tenancy\TenantManager;
use Tests\TestCase;

/**
 * The owner portal manages a company's admin accounts: add one, make someone in the
 * company an admin, change an admin back, or remove them, within the admin seats.
 */
class PlatformTenantAdminsTest extends TestCase
{
    public function test_the_owner_adds_promotes_demotes_and_removes_company_admins(): void
    {
        ['tenant' => $tenant, 'admin' => $admin, 'supervisor' => $supervisor, 'staff' => $staff] = $this->company();
        $tenant->update(['max_admins' => 3]);
        $owner = $this->actingAsSuperAdmin();
        $base = "/api/v1/central/tenants/{$tenant->id}";

        // People who could be made admin: everyone active who is not one yet.
        $codes = collect($owner->getJson("{$base}/people")->assertOk()->json('data'))->pluck('employee_code')->all();
        $this->assertEqualsCanonicalizing(['SUP-1', 'KH-0241'], $codes);

        // A brand-new admin account gets a one-time password.
        $new = $owner->postJson("{$base}/admins", ['name' => 'Second Admin', 'employee_code' => 'ADMIN2'])->assertCreated();
        $this->assertNotEmpty($new->json('password'));

        // Staff sign in by QR, so making them admin gives them a password; a supervisor keeps theirs.
        $this->assertNotEmpty($owner->postJson("{$base}/admins", ['user_id' => $staff->id])->assertCreated()->json('password'));
        $owner->postJson("{$base}/admins", ['user_id' => $supervisor->id])->assertUnprocessable()->assertJsonPath('error', 'ADMIN_LIMIT');

        $show = $owner->getJson($base)->assertOk();
        $this->assertCount(3, $show->json('stats.admins'));

        // Back to supervisor, then removed from the company: the seat is free again.
        $owner->patchJson("{$base}/admins/{$staff->id}", ['role' => 'supervisor'])->assertOk()->assertJsonPath('admin.role', 'supervisor');
        $second = $new->json('admin.id');
        $owner->patchJson("{$base}/admins/{$second}", ['role' => 'remove'])->assertOk()->assertJsonPath('admin.status', 'inactive');
        $owner->postJson("{$base}/admins", ['user_id' => $supervisor->id])->assertCreated()->assertJsonPath('password', null);

        app(TenantManager::class)->initialize($tenant);
        $this->assertSame(Role::Admin, $supervisor->fresh()->role);
        $this->assertSame(Role::Supervisor, $staff->fresh()->role);
        $this->assertSame('inactive', User::query()->find($second)->status);
        $this->assertCount(2, $owner->getJson($base)->json('stats.admins'));
        $this->assertTrue($admin->fresh()->isAdmin());
    }

    public function test_a_company_always_keeps_one_admin(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->company();
        $owner = $this->actingAsSuperAdmin();

        $owner->patchJson("/api/v1/central/tenants/{$tenant->id}/admins/{$admin->id}", ['role' => 'staff'])
            ->assertUnprocessable()->assertJsonPath('error', 'LAST_ADMIN');
        $owner->patchJson("/api/v1/central/tenants/{$tenant->id}/admins/{$admin->id}", ['role' => 'remove'])
            ->assertUnprocessable()->assertJsonPath('error', 'LAST_ADMIN');
    }

    public function test_seats_cannot_drop_below_the_active_admins(): void
    {
        ['tenant' => $tenant, 'supervisor' => $supervisor] = $this->company();
        $tenant->update(['max_admins' => 3]);
        $owner = $this->actingAsSuperAdmin();
        $base = "/api/v1/central/tenants/{$tenant->id}";
        $owner->postJson("{$base}/admins", ['user_id' => $supervisor->id])->assertCreated();

        // Two admins hold seats: one seat is refused until one of them stops being an admin.
        $owner->patchJson($base, ['max_admins' => 1])->assertUnprocessable()->assertJsonPath('error', 'ADMIN_SEATS_IN_USE');
        $owner->patchJson($base, ['max_admins' => 2])->assertOk()->assertJsonPath('data.max_admins', 2);

        $owner->patchJson("{$base}/admins/{$supervisor->id}", ['role' => 'supervisor'])->assertOk();
        $owner->patchJson($base, ['max_admins' => 1])->assertOk()->assertJsonPath('data.max_admins', 1);
    }

    public function test_a_demoted_admin_gets_supervisor_rights_without_signing_in_again(): void
    {
        ['tenant' => $tenant, 'supervisor' => $supervisor] = $this->company();
        $tenant->update(['max_admins' => 3]);
        $owner = $this->actingAsSuperAdmin()->getJson('/api/v1/central/tenants')->baseRequest->headers->get('Authorization');
        $base = "/api/v1/central/tenants/{$tenant->id}";
        $this->withHeader('Authorization', $owner)->postJson("{$base}/admins", ['user_id' => $supervisor->id])->assertCreated();

        // Signed in as an admin on their phone.
        app(TenantManager::class)->initialize($tenant);
        $session = app(TokenIssuer::class)->forTenantUser($tenant, $supervisor->fresh(), 'app', null, null);
        $this->withToken($session['access_token'])->getJson('/api/v1/settings')->assertOk();

        $this->withHeader('Authorization', $owner)->patchJson("{$base}/admins/{$supervisor->id}", ['role' => 'supervisor'])->assertOk();

        // The same session: the app's next look at /me shows a supervisor, and admin pages are refused.
        $me = $this->withToken($session['access_token'])->getJson('/api/v1/me')->assertOk();
        $this->assertSame('supervisor', $me->json('user.role'));
        $this->assertNotContains('settings.manage', $me->json('user.permissions'));
        $this->assertContains('requests.approve', $me->json('user.permissions'));
        $this->withToken($session['access_token'])->getJson('/api/v1/settings')->assertForbidden();
        // Still signed in: the session renews as before.
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $session['refresh_token']])->assertOk();
    }
}
