<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\CorrectionType;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Setting;
use App\Models\Timetable;
use App\Models\User;
use App\Services\FileStore;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Files go straight from the apps to object storage: ask for a ticket, PUT the
 * file to its signed link, then send the key with the request.
 */
class DirectUploadTest extends TestCase
{
    private const PDF = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Storage::fake('public');
    }

    private function ticket(User $user, string $purpose, string $type, int $size = 1000): TestResponse
    {
        return $this->actingAsTenantUser($user)->postJson('/api/v1/uploads', ['purpose' => $purpose, 'content_type' => $type, 'size' => $size]);
    }

    /**
     * What the phone does with the signed link: the file lands in storage under the ticket's key.
     */
    private function upload(User $user, string $purpose, string $type, string $bytes): string
    {
        $ticket = $this->ticket($user, $purpose, $type, strlen($bytes))->assertCreated()
            ->assertJsonPath('data.method', 'PUT')->assertJsonPath('data.headers.Content-Type', $type)->json('data');
        $this->assertNotEmpty($ticket['url']);
        Storage::disk('local')->put($ticket['key'], $bytes);

        return $ticket['key'];
    }

    private function png(int $w = 600, int $h = 400): string
    {
        $file = UploadedFile::fake()->image('p.png', $w, $h);

        return (string) file_get_contents($file->getRealPath());
    }

    private function jpeg(): string
    {
        $file = UploadedFile::fake()->image('me.jpg');

        return (string) file_get_contents($file->getRealPath());
    }

    public function test_a_leave_document_is_uploaded_straight_to_storage_and_kept_with_the_request(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $this->at('2026-12-02 09:00');
        $key = $this->upload($staff, 'leave_attachment', 'application/pdf', self::PDF);
        $this->assertMatchesRegularExpression("#^incoming/acme/{$staff->id}/leave_attachment/[0-9a-f-]{36}\\.pdf$#", $key);

        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => LeaveType::query()->where('code', 'sick')->value('id'), 'start_date' => '2026-12-03', 'end_date' => '2026-12-03',
            'reason' => 'Flu', 'attachment_key' => $key,
        ])->assertCreated()->assertJsonPath('data.has_attachment', true)->json('data.id');

        $path = LeaveRequest::query()->findOrFail($id)->attachment_path;
        $this->assertStringStartsWith('leave-attachments/acme/', $path);
        Storage::disk('local')->assertMissing($key);   // moved out of incoming/
        $this->assertSame(self::PDF, Storage::disk('local')->get($path));

        // The approver gets a short-lived link to fetch it straight from storage; older apps still get the file.
        $this->actingAsTenantUser($supervisor)->getJson("/api/v1/leave/requests/{$id}/attachment?link=1")->assertOk()->assertJsonPath('expires_in', 600)
            ->assertJsonStructure(['url']);
        $this->assertSame(self::PDF, $this->actingAsTenantUser($supervisor)->get("/api/v1/leave/requests/{$id}/attachment")->assertOk()->streamedContent());
    }

    public function test_an_upload_key_is_single_use_and_only_for_its_owner_and_purpose(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $this->at('2026-12-02 15:00');
        $morning = Timetable::query()->where('name', 'Morning')->firstOrFail();
        $correction = fn (User $u, string $key) => $this->actingAsTenantUser($u)->postJson('/api/v1/corrections', [
            'work_date' => '2026-12-02', 'timetable_id' => $morning->id, 'punch_type' => 'in', 'requested_time' => '07:58',
            'correction_type_id' => CorrectionType::query()->where('code', 'forget')->value('id'), 'reason' => 'Battery died', 'photo_key' => $key,
        ]);

        // Someone else's key, or a key made for another use, is refused.
        $key = $this->upload($staff, 'correction_attachment', 'image/png', $this->png());
        $correction($supervisor, $key)->assertStatus(422)->assertJsonPath('error', 'UPLOAD_NOT_FOUND');
        $leaveKey = $this->upload($staff, 'leave_attachment', 'image/png', $this->png());
        $correction($staff, $leaveKey)->assertStatus(422)->assertJsonPath('error', 'UPLOAD_NOT_FOUND');
        $correction($staff, 'incoming/acme/'.$staff->id.'/correction_attachment/made-up.png')->assertStatus(422)->assertJsonPath('error', 'UPLOAD_NOT_FOUND');

        // A fresh key works once.
        $key = $this->upload($staff, 'correction_attachment', 'image/png', $this->png());
        $correction($staff, $key)->assertCreated()->assertJsonPath('data.has_attachment', true);
        $this->assertCount(1, Storage::disk('local')->allFiles('correction-attachments/acme'));
    }

    public function test_the_file_must_really_be_what_the_ticket_allows(): void
    {
        ['staff' => $staff] = $this->company();
        $this->ticket($staff, 'selfie', 'application/pdf')->assertStatus(422)->assertJsonPath('error', 'UNSUPPORTED_FILE');
        $this->ticket($staff, 'leave_attachment', 'image/png', 9 * 1024 * 1024)->assertStatus(422)->assertJsonPath('error', 'FILE_TOO_LARGE');
        $this->ticket($staff, 'anything', 'image/png')->assertStatus(422)->assertJsonValidationErrors('purpose');

        // Called a PNG, but it is a script: refused and deleted.
        $key = $this->upload($staff, 'avatar', 'image/png', '<?php echo "hi";');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/me/photo', ['photo_key' => $key])->assertStatus(422)->assertJsonPath('error', 'UNSUPPORTED_FILE');
        Storage::disk('local')->assertMissing($key);
        $this->assertNull($staff->fresh()->avatar_path);
    }

    public function test_profile_photos_uploaded_directly_are_resized_into_public_storage(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $key = $this->upload($staff, 'avatar', 'image/png', $this->png(1200, 800));
        $url = $this->actingAsTenantUser($staff)->postJson('/api/v1/me/photo', ['photo_key' => $key])->assertOk()->json('user.avatar_url');

        $path = $staff->fresh()->avatar_path;
        $this->assertStringStartsWith('avatars/acme/', $path);
        $this->assertStringContainsString($path, (string) $url);
        $this->assertSame([512, 512], array_slice(getimagesizefromstring(Storage::disk('public')->get($path)), 0, 2));
        Storage::disk('local')->assertMissing($key);

        // HR uploads a photo for someone they manage: the ticket is HR's own.
        $key = $this->upload($admin, 'avatar', 'image/png', $this->png());
        $this->actingAsTenantUser($admin)->postJson("/api/v1/employees/{$staff->id}/photo", ['photo_key' => $key])->assertOk();
        $this->assertNotSame($path, $staff->fresh()->avatar_path);
    }

    public function test_profile_photo_links_in_minio_point_at_the_stored_object(): void
    {
        // The disk exactly as configured for Docker; building an address needs no connection.
        config(['filesystems.public_files' => 'minio-public']);

        // Stored as public/avatars/... in the bucket, so the address has public/ exactly once.
        $this->assertSame(rtrim((string) config('app.url'), '/').'/khcolo-atten/public/avatars/acme/a.jpg', app(FileStore::class)->publicUrl('avatars/acme/a.jpg'));
    }

    public function test_a_selfie_can_be_sent_as_an_upload_key(): void
    {
        ['staff' => $staff] = $this->company();
        Setting::query()->updateOrCreate(['key' => 'require_selfie'], ['value' => true]);
        $this->at('2026-12-02 07:55');
        $key = $this->upload($staff, 'selfie', 'image/jpeg', $this->jpeg());

        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps() + ['selfie_key' => $key])->assertCreated();
        $this->assertStringStartsWith('selfies/acme/2026-12-02/', AttendancePunch::query()->sole()->selfie_path);
    }

    public function test_report_exports_are_kept_in_storage_and_can_be_fetched_by_link(): void
    {
        ['admin' => $admin] = $this->company();
        $this->at('2026-12-10 09:00');

        $this->actingAsTenantUser($admin)->getJson('/api/v1/reports/export?month=2026-12&format=xlsx&link=1')->assertOk()
            ->assertJsonPath('name', 'acme-attendance-monthly-2026-12.xlsx')->assertJsonStructure(['url', 'expires_in']);
        $this->actingAsTenantUser($admin)->get('/api/v1/reports/export?month=2026-12')->assertOk();

        $kept = Storage::disk('local')->allFiles('exports/acme/2026-12');
        $this->assertCount(2, $kept);
        $this->assertSame(['acme-attendance-monthly-2026-12.csv', 'acme-attendance-monthly-2026-12.xlsx'], collect($kept)->map(fn ($p) => basename($p))->sort()->values()->all());
    }
}
