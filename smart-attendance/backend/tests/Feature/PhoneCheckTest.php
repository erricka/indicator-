<?php

namespace Tests\Feature;

use App\Models\TrustedDevice;
use App\Models\User;
use App\Services\Sms\SmsGateway;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Signing in to a company: the password (or HR's sign-in QR code), then the phone
 * number on the profile, then the code texted to it. Clocking in only works in the
 * installed phone app, after that check.
 */
class PhoneCheckTest extends TestCase
{
    private const PHONE_BROWSER = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';

    private const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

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
    private function signIn(string $device = self::PHONE_A, string $client = 'mobile', array $extra = [], string $username = 'KH-0241', string $platform = 'android'): TestResponse
    {
        return $this->postJson('/api/v1/auth/token', [
            'grant_type' => 'password', 'company' => 'acme', 'username' => $username, 'password' => 'password-123',
            'client' => $client, 'device_id' => $device, 'platform' => $platform, 'app_hash' => 'FA+9qCX9VSu',
        ] + $extra);
    }

    private function number(TestResponse $started, string $phone = '012 345 678'): TestResponse
    {
        return $this->postJson('/api/v1/auth/phone/number', ['challenge' => $started->json('challenge'), 'phone' => $phone]);
    }

    private function code(TestResponse $started, string $code): TestResponse
    {
        return $this->postJson('/api/v1/auth/phone/verify', ['challenge' => $started->json('challenge'), 'code' => $code]);
    }

    private function lastCode(): string
    {
        preg_match('/#(\d{6})$/', $this->texts[count($this->texts) - 1]['body'], $m);

        return $m[1];
    }

    /**
     * Password, number and code: the whole sign-in. Returns the token answer.
     *
     * @param  array<string, mixed>  $extra
     */
    private function fullSignIn(string $device = self::PHONE_A, string $client = 'mobile', string $platform = 'android', array $extra = []): TestResponse
    {
        $started = $this->signIn($device, $client, $extra, platform: $platform)->assertForbidden();
        $this->number($started)->assertOk();

        return $this->code($started, $this->lastCode())->assertOk();
    }

    public function test_the_number_must_be_the_one_on_the_profile_before_a_code_is_sent(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $started = $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_number_required')
            ->assertJsonMissingPath('access_token')->assertJsonMissingPath('phone_hint');
        $this->assertCount(0, $this->texts);

        // A wrong number is refused and nothing is texted.
        $this->number($started, '099 888 777')->assertUnprocessable()->assertJsonPath('error', 'PHONE_MISMATCH');
        $this->code($started, '123456')->assertStatus(409)->assertJsonPath('error', 'PHONE_NUMBER_REQUIRED');
        $this->assertCount(0, $this->texts);

        // The right one, written any usual way, gets the code.
        $this->number($started, '+855 12 345 678')->assertOk()->assertJsonPath('phone_hint', '•••• 678')->assertJsonPath('code_length', 6);
        $this->assertCount(1, $this->texts);
        $this->assertSame('+85512345678', $this->texts[0]['to']);
        // Android reads it by the app hash; browsers and iPhones by the last line.
        $this->assertStringContainsString("\nFA+9qCX9VSu\n", $this->texts[0]['body']);
        $this->assertMatchesRegularExpression('/\n@atten\.example\.com #\d{6}$/', $this->texts[0]['body']);
        $this->assertLessThanOrEqual(140, strlen($this->texts[0]['body']));
        $this->number($started)->assertStatus(409);

        $code = $this->lastCode();
        $this->code($started, $code === '000000' ? '111111' : '000000')->assertStatus(422)->assertJsonPath('error', 'INVALID_CODE');
        $this->code($started, $code)->assertOk()->assertJsonStructure(['access_token', 'refresh_token', 'user', 'tenant']);
        $this->code($started, $code)->assertStatus(410);   // once only
    }

    public function test_too_many_wrong_numbers_or_codes_end_the_sign_in(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $started = $this->signIn();
        $this->number($started, '099 000 001')->assertUnprocessable();
        $this->number($started, '099 000 002')->assertUnprocessable();
        $this->number($started, '099 000 003')->assertStatus(410)->assertJsonPath('error', 'INVALID_CHALLENGE');
        $this->number($started)->assertStatus(410);
        $this->assertCount(0, $this->texts);

        $started = $this->signIn();
        $this->number($started)->assertOk();
        $wrong = $this->lastCode() === '000000' ? '111111' : '000000';
        for ($i = 0; $i < 4; $i++) {
            $this->code($started, $wrong)->assertStatus(422);
        }
        $this->code($started, $wrong)->assertStatus(410);
        $this->code($started, $this->lastCode())->assertStatus(410);
    }

    public function test_codes_expire_and_new_ones_are_limited(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $started = $this->signIn();
        $this->postJson('/api/v1/auth/phone/resend', ['challenge' => $started->json('challenge')])->assertStatus(409);
        $this->number($started)->assertOk();
        $this->postJson('/api/v1/auth/phone/resend', ['challenge' => $started->json('challenge')])->assertStatus(429)->assertJsonPath('error', 'TOO_SOON');
        for ($i = 0; $i < 3; $i++) {
            $this->travel(31)->seconds();
            $this->postJson('/api/v1/auth/phone/resend', ['challenge' => $started->json('challenge')])->assertOk();
        }
        $this->travel(31)->seconds();
        $this->postJson('/api/v1/auth/phone/resend', ['challenge' => $started->json('challenge')])->assertStatus(429)->assertJsonPath('error', 'TOO_MANY_CODES');
        $this->assertCount(4, $this->texts);

        $started = $this->signIn();
        $this->number($started)->assertOk();
        $this->travel(11)->minutes();
        $this->code($started, $this->lastCode())->assertStatus(410);
    }

    public function test_every_sign_in_checks_the_number_on_the_app_and_the_website(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $this->fullSignIn();
        // Signing in again, even on the same phone, asks again.
        $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_number_required');
        $this->signIn(client: 'web')->assertForbidden()->assertJsonPath('error', 'phone_number_required');

        // An HR admin with no number of their own signs in to the website with the password;
        // once they have a number, it is checked too.
        $admin->update(['phone' => null, 'password' => 'password-123']);
        $this->signIn(client: 'web', username: $admin->employee_code)->assertOk()->assertJsonStructure(['access_token']);
        $admin->update(['phone' => '097 111 2222']);
        $this->signIn(client: 'web', username: $admin->employee_code)->assertForbidden()->assertJsonPath('error', 'phone_number_required');
    }

    public function test_phones_clock_in_and_computers_cannot(): void
    {
        $this->at('2026-12-02 07:55');
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $allowed = fn (TestResponse $r) => $r->assertJsonMissing(['error' => 'USE_YOUR_PHONE'])->assertJsonMissing(['error' => 'PHONE_CHECK_REQUIRED']);

        // A phone's browser clocks in after the texted code, and stays confirmed through refresh.
        $this->withHeader('User-Agent', self::PHONE_BROWSER);
        $web = $this->fullSignIn(client: 'web');
        $this->withToken($web->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();
        $fresh = $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $web->json('refresh_token'), 'client' => 'web'])->assertOk();
        $this->travel(2)->minutes();
        $allowed($this->withToken($fresh->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps()));
        $this->flushHeaders();

        // The installed app, too.
        $app = $this->fullSignIn();
        $allowed($this->withToken($app->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps()));

        // A computer signs in without a code but cannot clock in, even when it later pretends to be a phone.
        $this->withHeader('User-Agent', self::COMPUTER);
        $texts = count($this->texts);
        $computer = $this->signIn(client: 'web')->assertOk();
        $this->assertCount($texts, $this->texts);
        $this->withToken($computer->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        $this->flushHeaders();
        $this->withHeader('User-Agent', self::PHONE_BROWSER);
        $this->withToken($computer->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        $fresh = $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $computer->json('refresh_token'), 'client' => 'mobile', 'platform' => 'android'])->assertOk();
        $this->withToken($fresh->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        $this->flushHeaders();

        // HR sees each sign-in: newest first, with the IP address and phone or computer.
        $rows = $this->actingAsTenantUser($admin)->getJson("/api/v1/employees/{$staff->id}/sign-ins")->assertOk()->json('data');
        $this->assertSame(['computer', 'phone', 'phone'], array_column($rows, 'device'));
        $this->assertSame([false, true, false], array_column($rows, 'app'));
        $this->assertSame('127.0.0.1', $rows[0]['ip']);

        // An iPad signing in with its desktop-style description is a phone: it gets the code.
        $this->withHeader('User-Agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0.1 Safari/605.1.15')
            ->withHeader('X-Touch-Device', '1');
        $this->signIn(client: 'web')->assertForbidden()->assertJsonPath('error', 'phone_number_required');
        $this->flushHeaders();
    }

    public function test_a_session_without_the_check_cannot_clock_in(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);

        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'PHONE_CHECK_REQUIRED');
        $this->actingAsTenantUser($staff, client: 'web')->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'PHONE_CHECK_REQUIRED');
    }

    public function test_only_hr_and_the_unit_supervisor_see_someones_sign_ins(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $other = User::factory()->create(['employee_code' => 'KH-0999', 'phone' => '097 000 1111']);
        $this->actingAsTenantUser($supervisor)->getJson("/api/v1/employees/{$staff->id}/sign-ins")->assertOk();
        $this->actingAsTenantUser($other)->getJson("/api/v1/employees/{$staff->id}/sign-ins")->assertForbidden();
        $this->actingAsTenantUser($staff)->getJson("/api/v1/employees/{$staff->id}/sign-ins")->assertForbidden();
    }

    public function test_a_new_number_from_hr_must_be_confirmed_again_and_staff_cannot_change_it_themselves(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $staff->update(['phone' => '012 345 678']);
        $session = $this->fullSignIn();

        $this->withToken($session->json('access_token'))->patchJson('/api/v1/me', ['phone' => '099 888 777'])
            ->assertForbidden()->assertJsonPath('error', 'PHONE_LOCKED');

        $this->actingAsTenantUser($admin)->patchJson("/api/v1/employees/{$staff->id}", ['phone' => '099 888 777'])
            ->assertOk()->assertJsonPath('data.phone', '+85599888777');
        $this->assertSame(0, TrustedDevice::query()->count());
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $session->json('refresh_token')])->assertUnprocessable();

        $started = $this->signIn();
        $this->number($started)->assertUnprocessable()->assertJsonPath('error', 'PHONE_MISMATCH');
        $this->number($started, '099 888 777')->assertOk();
        $this->assertSame('+85599888777', $this->texts[count($this->texts) - 1]['to']);
    }

    public function test_no_number_old_apps_and_switched_off_companies(): void
    {
        ['staff' => $staff] = $this->company();
        $staff->update(['phone' => null]);
        $this->signIn()->assertForbidden()->assertJsonPath('error', 'phone_missing');
        $this->signIn(client: 'web')->assertForbidden()->assertJsonPath('error', 'phone_missing');

        $staff->update(['phone' => '012 345 678']);
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'acme', 'username' => 'KH-0241', 'password' => 'password-123', 'client' => 'mobile', 'platform' => 'android'])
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

    public function test_without_an_sms_service_phones_clock_in_and_computers_cannot(): void
    {
        $this->app->bind(SmsGateway::class, fn () => null);
        $this->at('2026-12-02 07:55');
        ['staff' => $staff] = $this->company();
        $web = $this->signIn(client: 'web')->assertOk();
        $this->withToken($web->json('access_token'))->postJson('/api/v1/attendance/punch', $this->gps())->assertCreated();

        $api = $this->actingAsTenantUser($staff);
        foreach ([
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        ] as $ua) {
            $api->withHeader('User-Agent', $ua)->postJson('/api/v1/attendance/punch', $this->gps())
                ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        }
        // An iPad (or an iPhone asking for the desktop site) calls itself a Mac; the app says it has a touch screen.
        $mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0.1 Safari/605.1.15';
        $api->withHeader('User-Agent', $mac)->withHeader('X-Touch-Device', '1')->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertJsonMissing(['error' => 'USE_YOUR_PHONE']);
        $this->flushHeaders();
        // A touch screen does not make Windows a phone.
        $this->actingAsTenantUser($staff)->withHeader('User-Agent', self::COMPUTER)->withHeader('X-Touch-Device', '1')->postJson('/api/v1/attendance/punch', $this->gps())
            ->assertForbidden()->assertJsonPath('error', 'USE_YOUR_PHONE');
        $this->flushHeaders();
        $api = $this->actingAsTenantUser($staff);
        foreach (['okhttp/4.12.0', self::PHONE_BROWSER] as $ua) {
            $api->withHeader('User-Agent', $ua)->postJson('/api/v1/attendance/punch', $this->gps())->assertJsonMissing(['error' => 'USE_YOUR_PHONE']);
        }
    }
}
