<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\AppNotification;
use App\Services\Sms\SmsGateway;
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

    public function test_the_phone_check_still_applies_and_the_code_is_used_up_when_it_passes(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $qr = $this->scan($admin, $staff);

        $this->signIn($qr)->assertForbidden()->assertJsonPath('error', 'phone_number_required');
        // Until the text is confirmed, the QR code still works (e.g. to start again).
        $check = $this->signIn($qr)->assertForbidden()->assertJsonPath('error', 'phone_number_required')->assertJsonMissingPath('access_token');
        $this->postJson('/api/v1/auth/phone/number', ['challenge' => $check->json('challenge'), 'phone' => '012 345 678'])->assertOk();
        $this->assertSame('+85512345678', $this->texts[0]['to']);

        preg_match('/#(\d{6})$/', $this->texts[0]['body'], $m);
        $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $check->json('challenge'), 'code' => $m[1]])->assertOk()->assertJsonStructure(['access_token']);

        $this->signIn($qr, 'phone-b-0000000000000002')->assertUnauthorized();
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
