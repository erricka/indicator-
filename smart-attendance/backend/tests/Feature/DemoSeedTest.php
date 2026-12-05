<?php

namespace Tests\Feature;

use App\Models\SuperAdmin;
use App\Models\Tenant;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DemoSeedTest extends TestCase
{
    public function test_a_public_server_gets_the_demo_company_once_and_no_owner_with_the_shared_password(): void
    {
        Http::fake(['date.nager.at/*' => Http::response([])]);

        $this->artisan('demo:seed', ['--code' => 'demo', '--without-owner' => true, '--if-missing' => true])->assertSuccessful();

        $this->assertSame(0, SuperAdmin::query()->count());
        $this->postJson('/api/v1/auth/token', ['grant_type' => 'password', 'company' => 'demo', 'username' => 'ADMIN1', 'password' => 'demo1234'])
            ->assertOk();

        $created = Tenant::query()->where('code', 'demo')->value('created_at');
        $this->artisan('demo:seed', ['--code' => 'demo', '--without-owner' => true, '--if-missing' => true])->assertSuccessful();
        $this->assertEquals($created, Tenant::query()->where('code', 'demo')->value('created_at'));
        $this->assertSame(1, Tenant::query()->count());
    }
}
