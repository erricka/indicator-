<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\AppNotification;
use App\Services\Sms\SmsGateway;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class QrSignInTest extends TestCase
{
    /** @var \ArrayObject<int, array{to: string, body: string}> */
    private \ArrayObject $texts;

    protected function setUp(): void
    {
        parent::setUp();
        $this->texts = $texts = new \ArrayObject;
        $this->app->bind(SmsGateway::class, fn () => new class($texts) implements SmsGateway
        {
            /** @param \ArrayObject<int, array{to: string, body: string}> $texts */
            public function __construct(private \ArrayObject $texts) {}

            public function send(string $to, string $body): void
            {
                $this->texts[] = ['to' => $to, 'body' => $body];
            }
        });
    }

    /**
     * What the phone app reads from the QR code: company, employee ID and the one-time code.
     *
     * @return array{0: string, 1: string, 2: string}
     */
    private function scan(User $admin, User $employee): array
    {
        $payload = $this->actingAsTenantUser($admin)->getJson("/api/v1/employees/{$employee->id}/invite")->assertOk()->json('payload');
        $this->app['auth']->forgetGuards();
        preg_match('/^khatt-invite:([a-z0-9-]+):(.+):([0-9a-f]{32})$/', $payload, $m);

        return [$m[1], $m[2], $m[3]];
    }

    /**
     * @param  array{0: string, 1: string, 2: string}  $qr
     */
    private function signIn(array $qr, string $device = 'phone-a-0000000000000001'): TestResponse
    {
        return $this->withHeaders(['Authorization' => ''])->postJson('/api/v1/auth/token', [
            'grant_type' => 'invite', 'company' => $qr[0], 'username' => $qr[1], 'invite_token' => $qr[2],
            'client' => 'mobile', 'device_id' => $device, 'platform' => 'android',
        ]);
    }

    public function test_scanning_the_qr_code_signs_the_new_employee_in_once(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $qr = $this->scan($admin, $staff);

        // Shown again, it is the same code until it is used.
        $this->assertSame($qr, $this->scan($admin, $staff));

        $this->signIn($qr)->assertOk()->assertJsonStructure(['access_token', 'refresh_token'])->assertJsonPath('user.employee_code', 'KH-0241');
        $this->signIn($qr)->assertUnauthorized()->assertJsonPath('error', 'invalid_grant');

        // HR can show a new one, e.g. for a new phone.
        $this->assertNotSame($qr[2], $this->scan($admin, $staff)[2]);
    }

    public function test_a_wrong_expired_or_other_persons_code_does_not_work(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        ['admin' => $admin, 'staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $qr = $this->scan($admin, $staff);

        $this->signIn([$qr[0], $qr[1], str_repeat('0', 32)])->assertUnauthorized();
        $this->signIn([$qr[0], $supervisor->employee_code, $qr[2]])->assertUnauthorized();
        $this->signIn(['other', $qr[1], $qr[2]])->assertUnauthorized();

        $this->travel(8)->days();
        $this->signIn($qr)->assertUnauthorized();
    }

    public function test_leavers_and_disabled_accounts_cannot_use_their_code(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $qr = $this->scan($admin, $staff);

        $staff->update(['status' => 'inactive']);
        $this->signIn($qr)->assertForbidden()->assertJsonPath('error', 'account_disabled');
    }

    public function test_the_qr_code_needs_no_texted_code_and_the_phone_can_clock_in(): void
    {
        $this->at('2026-12-02 07:55');
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $qr = $this->scan($admin, $staff);

        // Shown in person, the code is proof enough: signed in at once, nothing texted.
        $signedIn = $this->signIn($qr)->assertOk()->assertJsonStructure(['access_token', 'refresh_token']);
        $this->assertCount(0, $this->texts);
        $this->signIn($qr, 'phone-b-0000000000000002')->assertUnauthorized();

        // The phone counts as checked, also after the session is refreshed.
        $this->withToken($signedIn->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();
        $fresh = $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $signedIn->json('refresh_token'), 'client' => 'mobile', 'platform' => 'android'])->assertOk();
        $this->travel(2)->minutes();
        $this->withToken($fresh->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertJsonMissing(['error' => 'PHONE_CHECK_REQUIRED']);

        // In a phone's browser too (the link opened with the phone camera).
        $this->flushHeaders();
        $browser = $this->withHeaders(['Authorization' => '', 'User-Agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'])
            ->postJson('/api/v1/auth/token', ['grant_type' => 'invite', 'company' => $qr[0], 'username' => $qr[1], 'invite_token' => $this->scan($admin, $staff)[2], 'client' => 'web'])->assertOk();
        $this->assertCount(0, $this->texts);
        $this->withToken($browser->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertJsonMissing(['error' => 'PHONE_CHECK_REQUIRED']);
    }

    public function test_staff_without_a_phone_number_sign_in_with_the_qr_code(): void
    {
        // Even with texted codes switched back on, the QR code needs no number on the profile.
        config(['services.phone_check.enabled' => true]);
        $this->at('2026-12-02 07:55');
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => null]);

        $signedIn = $this->signIn($this->scan($admin, $staff))->assertOk()->assertJsonStructure(['access_token']);
        $this->assertCount(0, $this->texts);
        $this->withToken($signedIn->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();
        $this->signIn($this->scan($admin, $staff))->assertOk();
    }

    public function test_staff_sign_in_only_with_the_qr_code_from_their_supervisor(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        Mail::fake();
        ['admin' => $admin, 'staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $staff->update(['email' => 'sokha@acme.test', 'must_change_password' => true]);
        $password = fn (string $username) => $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => $username, 'password' => 'password-123']);

        // Even the right password is refused, with a message saying what to do instead.
        $password('KH-0241')->assertForbidden()->assertJsonPath('error', 'qr_sign_in_only')->assertJsonMissingPath('access_token');
        $password($supervisor->employee_code)->assertOk()->assertJsonStructure(['access_token']);

        // No password to reset or change, by themselves or by HR.
        $this->postJson('/api/v1/auth/password/forgot', ['company' => 'acme', 'username' => 'KH-0241'])->assertOk();
        Mail::assertNothingSent();
        $this->assertSame(0, $admin->notifications()->count());
        $this->actingAsTenantUser($admin)->postJson("/api/v1/employees/{$staff->id}/reset-password")->assertUnprocessable()->assertJsonPath('error', 'QR_SIGN_IN_ONLY');
        $this->app['auth']->forgetGuards();
        $me = $this->actingAsTenantUser($staff);
        $me->getJson('/api/v1/me')->assertJsonPath('user.must_change_password', false);
        $me->postJson('/api/v1/me/password', ['current_password' => 'password-123', 'password' => 'new-pass-123', 'password_confirmation' => 'new-pass-123'])
            ->assertForbidden()->assertJsonPath('error', 'QR_SIGN_IN_ONLY');
        $this->app['auth']->forgetGuards();

        // Their supervisor shows the code, as a link a phone's own camera opens in the browser app.
        $invite = $this->actingAsTenantUser($supervisor)->getJson("/api/v1/employees/{$staff->id}/invite")->assertOk();
        $this->assertSame(url('/app/').'/?invite='.rawurlencode($invite->json('payload')), $invite->json('link'));
        $this->app['auth']->forgetGuards();
        $qr = explode(':', substr($invite->json('payload'), strlen('khatt-invite:')));
        $this->signIn($qr)->assertOk()->assertJsonPath('user.employee_code', 'KH-0241');
    }

    public function test_promoting_staff_gives_them_a_password_shown_once(): void
    {
        ['admin' => $admin, 'staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        // Other changes to staff make no password.
        $api->patchJson("/api/v1/employees/{$staff->id}", ['position' => 'Cashier'])->assertOk()->assertJsonPath('password', null);

        $password = $api->patchJson("/api/v1/employees/{$staff->id}", ['role' => 'supervisor'])->assertOk()
            ->assertJsonPath('data.role', 'supervisor')->json('password');
        $this->assertIsString($password);
        $this->assertTrue($staff->fresh()->must_change_password);
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => $staff->employee_code, 'password' => $password])
            ->assertOk()->assertJsonStructure(['access_token']);

        // Someone who already has a password keeps it.
        $api->patchJson("/api/v1/employees/{$supervisor->id}", ['role' => 'admin'])->assertOk()->assertJsonPath('password', null);
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => $supervisor->employee_code, 'password' => 'password-123'])->assertOk();
    }

    public function test_supervisors_sign_in_with_their_password_and_no_texted_code(): void
    {
        ['supervisor' => $supervisor] = $this->company();
        $supervisor->update(['phone' => '012 999 888']);

        $this->postJson('/api/v1/auth/token', [
            'grant_type' => 'password', 'company' => 'acme', 'username' => $supervisor->employee_code, 'password' => 'password-123',
            'client' => 'mobile', 'platform' => 'android', 'device_id' => 'phone-a-0000000000000001',
        ])->assertOk()->assertJsonStructure(['access_token']);
        $this->assertCount(0, $this->texts);
    }

    public function test_a_shown_code_lasts_fifteen_minutes(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $qr = $this->scan($admin, $staff);

        $this->travel(16)->minutes();
        $this->signIn($qr)->assertUnauthorized();
        $this->signIn($this->scan($admin, $staff))->assertOk();
    }

    public function test_a_notification_opens_in_full_and_is_marked_read(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $body = str_repeat('Team lunch on Friday at the riverside office. ', 8);
        $staff->notify(new AppNotification('announcement', 'Team lunch', $body, ['screen' => 'notifications', 'from' => 'Ada Admin'], push: false, translate: false));
        $api = $this->actingAsTenantUser($staff);
        $id = $api->getJson('/api/v1/notifications')->assertJsonPath('unread', 1)->json('data.0.id');

        $api->getJson("/api/v1/notifications/{$id}")->assertOk()
            ->assertJsonPath('data.data.body', $body)->assertJsonPath('data.data.from', 'Ada Admin')
            ->assertJsonPath('data.read', true)->assertJsonPath('unread', 0);

        // Nobody opens someone else's.
        $this->actingAsTenantUser($admin)->getJson("/api/v1/notifications/{$id}")->assertNotFound();
    }
}
