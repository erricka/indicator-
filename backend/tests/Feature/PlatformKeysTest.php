<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

class PlatformKeysTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/jwt-test-'.uniqid();
        config(['jwt.key_path' => $this->dir]);
        DB::connection('central')->table('platform_keys')->delete();
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    public function test_signing_keys_come_back_from_the_database_when_the_files_are_gone(): void
    {
        $this->artisan('jwt:keys')->assertSuccessful();
        $first = file_get_contents($this->dir.'/private.pem');
        $stored = DB::connection('central')->table('platform_keys')->where('name', 'jwt')->value('value');
        $this->assertNotNull($stored);
        $this->assertStringNotContainsString('PRIVATE KEY', $stored);   // encrypted with APP_KEY

        // A new container without a persistent disk: same keys, nobody signed out.
        File::deleteDirectory($this->dir);
        $this->artisan('jwt:keys')->expectsOutputToContain('restored from the database')->assertSuccessful();
        $this->assertSame($first, file_get_contents($this->dir.'/private.pem'));

        $this->artisan('jwt:keys', ['--force' => true])->assertSuccessful();
        $this->assertNotSame($first, file_get_contents($this->dir.'/private.pem'));
        File::deleteDirectory($this->dir);
        $this->artisan('jwt:keys')->assertSuccessful();
        $this->assertNotSame($first, file_get_contents($this->dir.'/private.pem'));   // the replacement, not the old pair
    }

    public function test_keys_made_before_the_database_copy_existed_are_copied_in(): void
    {
        $this->artisan('jwt:keys')->assertSuccessful();
        $pem = file_get_contents($this->dir.'/private.pem');
        DB::connection('central')->table('platform_keys')->delete();

        $this->artisan('jwt:keys')->assertSuccessful();   // files exist: keeps them and stores a copy
        File::deleteDirectory($this->dir);
        $this->artisan('jwt:keys')->assertSuccessful();
        $this->assertSame($pem, file_get_contents($this->dir.'/private.pem'));
    }
}
