<?php

namespace Tests\Feature;

use App\Models\TrustedDevice;
use App\Services\Sms\SmsGateway;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class PhoneCheckTest extends TestCase
{
    /** @var \ArrayObject<int, array{to: string, body: string}> */
    private \ArrayObject $texts;

    private const PHONE_A = 'phone-a-0000000000000001';

    private const PHONE_B = 'phone-b-0000000000000002';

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
        config(['app.url' => 'https://atten.example.com']);
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    private function signIn(string $device = self::PHONE_A, string $client = 'mobile', array $extra = []): TestResponse
    {
        return $this->postJson('/api/v1/auth/token', [
            'grant_type' => 'password', 'company' => 'acme', 'username' => 'KH-0241', 'password' => 'password-123',
            'client' => $client, 'device_id' => $device, 'platform' => 'android', 'app_hash' => 'FA+9qCX9VSu',
        ] + $extra);
    }

    private function lastCode(): string
    {
        preg_match('/#(\d{6})$/', $this->texts[count($this->texts) - 1]['body'], $m);

        return $m[1];
    }

    public function test_the_first_sign_in_on_a_phone_needs_the_text_sent_to_the_profile_number(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $check = $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_check_required')
            ->assertJsonPath('phone_hint', '•••• 678')->assertJsonPath('code_length', 6)->assertJsonMissingPath('access_token');
        $this->assertCount(1, $this->texts);
        $this->assertSame('+85512345678', $this->texts[0]['to']);
        // Android reads it by the app hash; browsers and iPhones by the last line.
        $this->assertStringContainsString("\nFA+9qCX9VSu\n", $this->texts[0]['body']);
        $this->assertMatchesRegularExpression('/\n@atten\.example\.com #\d{6}$/', $this->texts[0]['body']);
        $this->assertLessThanOrEqual(140, strlen($this->texts[0]['body']));

        $code = $this->lastCode();
        $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $check->json('challenge'), 'code' => $code === '000000' ? '111111' : '000000'])
            ->assertStatus(422)->assertJsonPath('error', 'INVALID_CODE');
        $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $check->json('challenge'), 'code' => $code])
            ->assertOk()->assertJsonStructure(['access_token', 'refresh_token', 'user', 'tenant']);
        $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $check->json('challenge'), 'code' => $code])->assertStatus(410);   // once only

        // That phone is trusted now; another phone is asked again.
        $this->signIn()->assertOk()->assertJsonStructure(['access_token']);
        $this->signIn(self::PHONE_B)->assertForbidden()->assertJsonPath('error', 'phone_check_required');
        $this->assertSame(1, TrustedDevice::query()->count());
    }

    public function test_check_ins_need_a_session_from_a_checked_phone(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        // The HR website is not checked, but cannot be used to check in.
        $web = $this->signIn(client: 'web')->assertOk()->json('access_token');
        $this->withToken($web)->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'PHONE_CHECK_REQUIRED');

        $challenge = $this->signIn()->json('challenge');
        $session = $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $challenge, 'code' => $this->lastCode()])->assertOk();
        $this->withToken($session->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertJsonMissing(['error' => 'PHONE_CHECK_REQUIRED']);

        // Refreshing the session keeps it checked.
        $fresh = $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $session->json('refresh_token'), 'client' => 'mobile'])->assertOk();
        $this->withToken($fresh->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertJsonMissing(['error' => 'PHONE_CHECK_REQUIRED']);
    }

    public function test_a_new_number_from_hr_must_be_confirmed_again_and_staff_cannot_change_it_themselves(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $session = $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $this->signIn()->json('challenge'), 'code' => $this->lastCode()])->assertOk();

        $this->withToken($session->json('access_token'))->patchJson('/api/v1/me', ['phone' => '099 888 777'])
            ->assertForbidden()->assertJsonPath('error', 'PHONE_LOCKED');

        $this->actingAsTenantUser($admin)->patchJson("/api/v1/employees/{$staff->id}", ['phone' => '099 888 777'])
            ->assertOk()->assertJsonPath('data.phone', '+85599888777');
        $this->assertSame(0, TrustedDevice::query()->count());
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $session->json('refresh_token')])->assertUnprocessable();
        $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_check_required');
        $this->assertSame('+85599888777', $this->texts[count($this->texts) - 1]['to']);
    }

    public function test_no_number_old_apps_and_switched_off_companies(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => null]);
        $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_missing');

        $staff->update(['phone' => '012 345 678']);
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'KH-0241', 'password' => 'password-123', 'client' => 'mobile'])
            ->assertForbidden()->assertJsonPath('error', 'app_update_required');

        config(['services.phone_check.skip_companies' => 'demo, acme']);
        $this->signIn()->assertOk();
        $this->assertCount(0, $this->texts);
    }

    public function test_hr_must_give_new_staff_a_phone_number_of_their_own(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $api = $this->actingAsTenantUser($admin);

        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0900', 'name' => 'No Phone'])
            ->assertUnprocessable()->assertJsonValidationErrors('phone');
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0900', 'name' => 'Same Phone', 'phone' => '+855 12 345 678'])
            ->assertUnprocessable()->assertJsonValidationErrors('phone');
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0900', 'name' => 'New Starter', 'phone' => '097 111 2222'])
            ->assertCreated()->assertJsonPath('data.phone', '+855971112222');
        $api->patchJson("/api/v1/employees/{$staff->id}", ['phone' => ''])->assertUnprocessable()->assertJsonValidationErrors('phone');
    }

    public function test_without_an_sms_service_nothing_changes(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        $this->company();
        $this->signIn()->assertOk();
    }

    public function test_nobody_clocks_in_from_a_computer(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);
        $computers = [
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        ];
        foreach ($computers as $ua) {
            $api->withHeader('User-Agent', $ua)->postJson('/api/v1/attendance/punch', $this->gps())
                ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        }
        $phones = [
            'Mozilla/5.0 (Linux; Android 15; SM-A566B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
            'okhttp/4.12.0',
            'KHCOLO%20Atten/1 CFNetwork/3826.500.111 Darwin/24.4.0',
        ];
        foreach ($phones as $ua) {
            $api->withHeader('User-Agent', $ua)->postJson('/api/v1/attendance/punch', $this->gps())
                ->assertJsonMissing(['error' => 'USE_YOUR_PHONE']);
        }
    }
}
