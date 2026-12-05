<?php

namespace Tests\Feature;

use App\Models\AuditEntry;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ProfileTest extends TestCase
{
    public function test_people_change_their_own_phone_and_language_but_nothing_hr_keeps(): void
    {
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);

        $api->patchJson('/api/v1/me', ['phone' => '+855 12 345 678', 'name' => 'Someone Else', 'position' => 'Director'])
            ->assertOk()->assertJsonPath('user.phone', '+855 12 345 678')->assertJsonPath('user.name', 'Sokha Kim');
        $api->patchJson('/api/v1/me', ['language' => 'km'])->assertOk()->assertJsonPath('user.language', 'km')->assertJsonPath('user.phone', '+855 12 345 678');
        $api->patchJson('/api/v1/me', ['phone' => 'call me maybe'])->assertStatus(422)->assertJsonValidationErrors('phone');
        $api->patchJson('/api/v1/me', ['phone' => null])->assertOk()->assertJsonPath('user.phone', null);

        $change = AuditEntry::query()->where('action', 'employee.updated')->where('actor_id', $staff->id)->first();
        $this->assertSame('+855 12 345 678', $change?->after['phone']);
    }

    public function test_a_photo_is_cropped_resized_and_replaced(): void
    {
        Storage::fake('public');
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);

        $first = $api->post('https://attendance.example.test/api/v1/me/photo', ['photo' => UploadedFile::fake()->image('me.png', 1200, 800)], ['Accept' => 'application/json'])
            ->assertOk()->json('user.avatar_url');
        $path = $staff->fresh()->avatar_path;
        $this->assertStringStartsWith('avatars/acme/', $path);
        $this->assertStringEndsWith('.jpg', $path);
        $this->assertSame('https://attendance.example.test/storage/'.$path, $first);
        [$width, $height, $type] = getimagesizefromstring(Storage::disk('public')->get($path));
        $this->assertSame([512, 512, IMAGETYPE_JPEG], [$width, $height, $type]);

        $api->post('/api/v1/me/photo', ['photo' => UploadedFile::fake()->image('new.jpg', 300, 300)], ['Accept' => 'application/json'])->assertOk();
        Storage::disk('public')->assertMissing($path);   // the old photo is gone
        $this->assertSame(1, count(Storage::disk('public')->allFiles('avatars')));

        $api->deleteJson('/api/v1/me/photo')->assertOk()->assertJsonPath('user.avatar_url', null);
        $this->assertSame([], Storage::disk('public')->allFiles('avatars'));
        $this->assertSame(['employee.photo_changed', 'employee.photo_changed', 'employee.photo_removed'], AuditEntry::query()->orderBy('id')->pluck('action')->all());
    }

    public function test_only_pictures_are_accepted(): void
    {
        Storage::fake('public');
        ['staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($staff);

        $api->post('/api/v1/me/photo', ['photo' => UploadedFile::fake()->create('cv.pdf', 100, 'application/pdf')], ['Accept' => 'application/json'])
            ->assertStatus(422)->assertJsonValidationErrors('photo');
        $api->post('/api/v1/me/photo', ['photo' => UploadedFile::fake()->createWithContent('fake.png', 'not really a picture')], ['Accept' => 'application/json'])
            ->assertStatus(422);
        $this->assertNull($staff->fresh()->avatar_path);
    }

    public function test_hr_sets_photos_for_the_people_they_manage(): void
    {
        Storage::fake('public');
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->company();
        $other = User::factory()->create(['employee_code' => 'KH-9000']);
        $photo = fn () => ['photo' => UploadedFile::fake()->image('p.jpg', 400, 400)];

        $this->actingAsTenantUser($supervisor)->post("/api/v1/employees/{$staff->id}/photo", $photo(), ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.id', $staff->id);
        $this->actingAsTenantUser($supervisor)->post("/api/v1/employees/{$other->id}/photo", $photo(), ['Accept' => 'application/json'])->assertForbidden();
        $this->actingAsTenantUser($staff)->post("/api/v1/employees/{$other->id}/photo", $photo(), ['Accept' => 'application/json'])->assertForbidden();
        $this->actingAsTenantUser($admin)->deleteJson("/api/v1/employees/{$staff->id}/photo")->assertOk()->assertJsonPath('data.avatar_url', null);
    }
}
