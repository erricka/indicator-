<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WorkSiteMapLinkTest extends TestCase
{
    /** Where Google sends the KHCOLO share link (map centre @…, place pin !3d…!4d…). */
    private const KHCOLO = 'https://www.google.com/maps/place/KHCOLO/@11.599007,104.8742589,19.3z/data=!4m6!3m5!1s0x3109535339f87477:0xe51e796b94f834e0!8m2!3d11.5991759!4d104.8754808!16s%2Fg%2F11y42h2kv0!18m1!1e1?entry=tts';

    public function test_a_shared_google_maps_link_gives_the_place_pin(): void
    {
        ['admin' => $admin] = $this->company();
        Http::fake(['maps.app.goo.gl/*' => Http::response('', 302, ['Location' => self::KHCOLO])]);

        $this->actingAsTenantUser($admin)->postJson('/api/v1/locations/map-link', ['url' => 'https://maps.app.goo.gl/dAaT9PjMDVgRyGiCA'])
            ->assertOk()
            ->assertJsonPath('data.latitude', 11.5991759)
            ->assertJsonPath('data.longitude', 104.8754808)
            ->assertJsonPath('data.name', 'KHCOLO');
        Http::assertSentCount(1);
    }

    public function test_full_links_are_read_without_going_online(): void
    {
        ['admin' => $admin] = $this->company();
        Http::fake();
        $api = $this->actingAsTenantUser($admin);

        $api->postJson('/api/v1/locations/map-link', ['url' => self::KHCOLO])->assertOk()->assertJsonPath('data.latitude', 11.5991759);
        $api->postJson('/api/v1/locations/map-link', ['url' => 'https://www.google.com/maps/@11.5564,104.9282,17z'])
            ->assertOk()->assertJsonPath('data.longitude', 104.9282)->assertJsonPath('data.name', null);
        $api->postJson('/api/v1/locations/map-link', ['url' => 'https://maps.google.com/?q=11.55,104.92'])->assertOk()->assertJsonPath('data.latitude', 11.55);
        Http::assertNothingSent();
    }

    public function test_only_google_maps_addresses_are_fetched(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        Http::fake(['maps.app.goo.gl/*' => Http::response('', 302, ['Location' => 'http://169.254.169.254/latest/meta-data/'])]);
        $api = $this->actingAsTenantUser($admin);

        $api->postJson('/api/v1/locations/map-link', ['url' => 'https://evil.example/maps/@11.5,104.9'])->assertUnprocessable()->assertJsonPath('error', 'NOT_A_MAP_LINK');
        $api->postJson('/api/v1/locations/map-link', ['url' => 'http://maps.app.goo.gl/abc'])->assertJsonPath('error', 'NOT_A_MAP_LINK');
        // A short link that redirects elsewhere is refused before anything else is fetched.
        $api->postJson('/api/v1/locations/map-link', ['url' => 'https://maps.app.goo.gl/abc'])->assertJsonPath('error', 'NOT_A_MAP_LINK');
        Http::assertSent(fn (Request $r) => str_starts_with($r->url(), 'https://maps.app.goo.gl/'));
        Http::assertSentCount(1);

        $this->actingAsTenantUser($staff)->postJson('/api/v1/locations/map-link', ['url' => self::KHCOLO])->assertForbidden();
    }

    public function test_a_site_needs_a_position_or_office_network(): void
    {
        ['admin' => $admin] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        // A Google Maps link pasted without "Use link" used to save a site nobody could check in at.
        $api->postJson('/api/v1/locations', ['name' => 'Nowhere', 'kind' => 'circle', 'latitude' => null, 'longitude' => null, 'ip_ranges' => []])
            ->assertUnprocessable()->assertJsonPath('error', 'SITE_NEEDS_POSITION');
        $api->postJson('/api/v1/locations', ['name' => 'Half', 'latitude' => 11.55])->assertUnprocessable()->assertJsonValidationErrors('longitude');

        $api->postJson('/api/v1/locations', ['name' => 'Wi-Fi only', 'ip_ranges' => ['203.0.113.0/24']])->assertCreated();
        $id = $api->postJson('/api/v1/locations', ['name' => 'Office', 'latitude' => 11.55, 'longitude' => 104.92])->assertCreated()->json('data.id');

        $api->patchJson("/api/v1/locations/{$id}", ['latitude' => null, 'longitude' => null])->assertUnprocessable()->assertJsonPath('error', 'SITE_NEEDS_POSITION');
        $api->patchJson("/api/v1/locations/{$id}", ['name' => 'Head office'])->assertOk()->assertJsonPath('data.latitude', 11.55);
    }
}
