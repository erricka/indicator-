<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Services\TenantSettings;
use Tests\TestCase;

class SettingSecretsTest extends TestCase
{
    public function test_the_telegram_bot_token_is_encrypted_at_rest_and_masked_in_the_api(): void
    {
        ['admin' => $admin] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        $api->putJson('/api/v1/settings', ['telegram_bot_token' => '123456:secret-bot-token'])
            ->assertOk()->assertJsonPath('data.telegram_bot_token', '••••••');

        $stored = Setting::query()->whereKey('telegram_bot_token')->value('value');
        $this->assertStringNotContainsString('secret-bot-token', (string) $stored);
        $this->assertSame('123456:secret-bot-token', app(TenantSettings::class)->get('telegram_bot_token'));

        // Saving the masked placeholder back leaves the token alone.
        $api->putJson('/api/v1/settings', ['telegram_bot_token' => '••••••'])->assertOk();
        $this->assertSame('123456:secret-bot-token', app(TenantSettings::class)->get('telegram_bot_token'));
    }

    public function test_settings_always_include_every_field_even_for_a_company_that_never_saved_them(): void
    {
        ['admin' => $admin] = $this->company();
        Setting::query()->whereIn('key', ['telegram_bot_token', 'telegram_chat_id', 'telegram_events'])->delete();

        $this->actingAsTenantUser($admin)->getJson('/api/v1/settings')->assertOk()
            ->assertJsonPath('data.telegram_bot_token', null)->assertJsonPath('data.telegram_chat_id', null)
            ->assertJsonPath('data.telegram_events', ['punch', 'request'])->assertJsonPath('data.allowed_modes', ['office', 'remote', 'field']);

        // The page saves every field back, empty ones included.
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['telegram_bot_token' => null, 'telegram_chat_id' => null, 'require_selfie' => true])
            ->assertOk()->assertJsonPath('data.require_selfie', true)->assertJsonPath('data.telegram_chat_id', null);
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['telegram_chat_id' => '-1001'])->assertJsonPath('data.telegram_chat_id', '-1001');
        $this->actingAsTenantUser($admin)->putJson('/api/v1/settings', ['telegram_chat_id' => null])->assertJsonPath('data.telegram_chat_id', null);
    }

    public function test_a_token_saved_before_encryption_is_still_readable(): void
    {
        $this->company();
        Setting::query()->updateOrCreate(['key' => 'telegram_bot_token'], ['value' => 'legacy-plain-token']);

        $this->assertSame('legacy-plain-token', app(TenantSettings::class)->get('telegram_bot_token'));
    }
}
