<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\File;
use Tests\TestCase;

class AppUpdateTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/app-updates-'.uniqid();
        File::ensureDirectoryExists("{$this->dir}/2");
        $asset = fn (string $path, string $ext, string $type) => ['path' => $path, 'hash' => 'h-'.$ext, 'key' => 'k-'.$ext, 'contentType' => $type, 'fileExtension' => ".{$ext}"];
        File::put("{$this->dir}/2/update.json", json_encode([
            'id' => '05d2dd18-bb96-4c77-ab53-e826a4e5f721', 'createdAt' => '2026-12-07T04:00:00.000Z', 'runtimeVersion' => '2',
            'launchAsset' => $asset('_expo/static/js/android/entry-abc.hbc', 'bundle', 'application/javascript'),
            'assets' => [$asset('assets/1f2e', 'png', 'image/png')],
            'expoClient' => ['name' => 'KHCOLO Atten', 'runtimeVersion' => '2'],
        ]));
        File::put("{$this->dir}/current.json", json_encode(['runtimeVersion' => '2']));
        config(['services.app_updates.path' => $this->dir, 'services.app_updates.android_url' => 'https://example.com/app.apk']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    /**
     * @return array<string, mixed>
     */
    private function part(string $body, string $name): ?array
    {
        preg_match('/name="'.$name.'"\r\n\r\n(.*?)\r\n--/s', $body, $m);

        return isset($m[1]) ? json_decode($m[1], true) : null;
    }

    public function test_the_installed_app_gets_the_newest_code(): void
    {
        $res = $this->get('/api/v1/app/update', ['expo-protocol-version' => '1', 'expo-platform' => 'android', 'expo-runtime-version' => '2'])
            ->assertOk()->assertHeader('expo-protocol-version', '1')->assertHeader('expo-sfv-version', '0');
        $this->assertStringStartsWith('multipart/mixed; boundary=', $res->headers->get('Content-Type'));

        $manifest = $this->part($res->getContent(), 'manifest');
        $this->assertSame('05d2dd18-bb96-4c77-ab53-e826a4e5f721', $manifest['id']);
        $this->assertSame('2', $manifest['runtimeVersion']);
        $this->assertStringEndsWith('/updates/2/_expo/static/js/android/entry-abc.hbc', $manifest['launchAsset']['url']);
        $this->assertStringEndsWith('/updates/2/assets/1f2e', $manifest['assets'][0]['url']);
        $this->assertSame('KHCOLO Atten', $manifest['extra']['expoClient']['name']);
        $this->assertArrayNotHasKey('path', $manifest['launchAsset']);
    }

    public function test_nothing_new_for_the_same_code_or_another_runtime(): void
    {
        $same = $this->get('/api/v1/app/update', ['expo-protocol-version' => '1', 'expo-platform' => 'android', 'expo-runtime-version' => '2', 'expo-current-update-id' => '05d2dd18-bb96-4c77-ab53-e826a4e5f721']);
        $this->assertSame(['type' => 'noUpdateAvailable'], $this->part($same->getContent(), 'directive'));

        foreach ([['android', '1'], ['ios', '2'], ['android', '../2']] as [$platform, $runtime]) {
            $res = $this->get('/api/v1/app/update', ['expo-protocol-version' => '1', 'expo-platform' => $platform, 'expo-runtime-version' => $runtime])->assertOk();
            $this->assertSame(['type' => 'noUpdateAvailable'], $this->part($res->getContent(), 'directive'));
            $this->assertNull($this->part($res->getContent(), 'manifest'));
        }
    }

    public function test_older_installs_are_told_where_to_get_the_new_version(): void
    {
        $this->getJson('/api/v1/app/latest')->assertOk()->assertExactJson(['runtime_version' => '2', 'android_url' => 'https://example.com/app.apk']);
    }
}
