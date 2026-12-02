<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Tenancy\TenantManager;
use DateTimeInterface;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Every file people upload or the system generates, kept in object storage (MinIO in Docker).
 *
 * Uploads go straight from the app to storage:
 *  1. the app asks for a ticket (POST /uploads): a signed PUT link to a one-off key under incoming/;
 *  2. it PUTs the file to that link, never through the API;
 *  3. it sends the key with the request (leave, missed punch, clock-in, profile photo);
 *  4. the API checks the ticket is the caller's and for that use, checks the file, and moves it into place.
 * Files that are never claimed are deleted by a storage lifecycle rule after a day.
 *
 * Older app versions still send the file in the request; it ends up in the same place.
 * Private files are only handed out as short-lived signed links (or streamed) after the caller's permission check.
 */
class FileStore
{
    public const TICKET_MINUTES = 30;

    private const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

    /**
     * What each upload is for: the file types and size allowed and the folder it is kept in.
     *
     * @var array<string, array{types: list<string>, max_kb: int, folder: string}>
     */
    public const PURPOSES = [
        'selfie' => ['types' => self::IMAGES, 'max_kb' => 4096, 'folder' => 'selfies'],
        'leave_attachment' => ['types' => [...self::IMAGES, 'application/pdf'], 'max_kb' => 8192, 'folder' => 'leave-attachments'],
        'correction_attachment' => ['types' => [...self::IMAGES, 'application/pdf'], 'max_kb' => 8192, 'folder' => 'correction-attachments'],
        'avatar' => ['types' => ['image/jpeg', 'image/png', 'image/webp'], 'max_kb' => 8192, 'folder' => 'avatars'],
    ];

    private const EXTENSIONS = [
        'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/heic' => 'heic', 'image/heif' => 'heif', 'application/pdf' => 'pdf',
    ];

    public function __construct(private TenantManager $tenancy) {}

    public function disk(): Filesystem
    {
        return Storage::disk(config('filesystems.files'));
    }

    public function publicDisk(): Filesystem
    {
        return Storage::disk(config('filesystems.public_files'));
    }

    /**
     * A signed link the app PUTs the file to, and the key it then sends with its request.
     *
     * @return array{key: string, url: string, method: string, headers: array<string, string>, expires_at: string, max_bytes: int}
     */
    public function ticket(User $user, string $purpose, string $contentType, int $size): array
    {
        $rule = self::PURPOSES[$purpose];
        if (! in_array($contentType, $rule['types'], true)) {
            throw new ApiException('UNSUPPORTED_FILE', 'That kind of file is not accepted here.');
        }
        if ($size > $rule['max_kb'] * 1024) {
            throw new ApiException('FILE_TOO_LARGE', 'The file is too large (at most :mb MB).', 422, ['mb' => $rule['max_kb'] / 1024]);
        }
        $key = sprintf('incoming/%s/%d/%s/%s.%s', $this->tenantCode(), $user->id, $purpose, Str::uuid(), self::EXTENSIONS[$contentType]);
        $expires = now()->addMinutes(self::TICKET_MINUTES);
        $signed = $this->disk()->temporaryUploadUrl($key, $expires, ['ContentType' => $contentType]);
        Cache::put($this->ticketKey($key), ['user_id' => $user->id, 'purpose' => $purpose, 'tenant' => $this->tenantCode()], $expires);

        $headers = ['Content-Type' => $contentType];
        foreach ($signed['headers'] as $name => $values) {
            if (strtolower((string) $name) !== 'host') {
                $headers[(string) $name] = is_array($values) ? implode(', ', $values) : (string) $values;
            }
        }

        return ['key' => $key, 'url' => $signed['url'], 'method' => 'PUT', 'headers' => $headers, 'expires_at' => $expires->toIso8601String(), 'max_bytes' => $rule['max_kb'] * 1024];
    }

    /**
     * Keeps a file sent with a request (an upload key, or the file itself from older apps)
     * and returns where it is stored, or null when nothing was sent.
     */
    public function keep(User $user, string $purpose, UploadedFile|string|null $source, ?string $subfolder = null): ?string
    {
        if ($source === null || $source === '') {
            return null;
        }
        $folder = implode('/', array_filter([self::PURPOSES[$purpose]['folder'], $this->tenantCode(), $subfolder]));
        if ($source instanceof UploadedFile) {
            return $this->disk()->putFileAs($folder, $source, Str::uuid().'.'.($source->guessExtension() ?: $source->extension() ?: 'bin')) ?: throw new ApiException('UPLOAD_FAILED', 'The file could not be saved. Try again.', 503);
        }

        $this->checkUploaded($user, $purpose, $source);
        $path = $folder.'/'.basename($source);
        $this->disk()->move($source, $path);

        return $path;
    }

    /**
     * The bytes of a direct upload that is processed rather than kept as-is (profile photos).
     * The upload is removed once read.
     */
    public function take(User $user, string $purpose, string $key): string
    {
        $bytes = $this->checkUploaded($user, $purpose, $key);
        $this->disk()->delete($key);

        return $bytes;
    }

    /**
     * Hands out a private file: a short-lived signed link when the app asks for one
     * (`?link=1`, then fetched straight from storage), else the file itself.
     */
    public function serve(Request $request, string $path, ?string $downloadName = null): Response
    {
        if ($request->boolean('link')) {
            return new JsonResponse(['url' => $this->link($path, $downloadName), 'expires_in' => 600]);
        }
        abort_unless($this->disk()->exists($path), 404);

        return $this->disk()->response($path, $downloadName);
    }

    /**
     * A signed link to a private file, valid for a few minutes.
     */
    public function link(string $path, ?string $downloadName = null, ?DateTimeInterface $until = null): string
    {
        $options = $downloadName ? ['ResponseContentDisposition' => 'attachment; filename="'.addcslashes($downloadName, '"\\').'"'] : [];

        return $this->disk()->temporaryUrl($path, $until ?? now()->addMinutes(10), $options);
    }

    /**
     * Where anyone can load a public file (profile photos). On the plain server disk the
     * address is built from the request, so it is right even when APP_URL is not.
     */
    public function publicUrl(?string $path): ?string
    {
        if (! $path) {
            return null;
        }
        if (config('filesystems.public_files') === 'public' && app()->bound('request') && request()->getHost() !== '') {
            return request()->root().'/storage/'.$path;
        }

        return $this->publicDisk()->url($path);
    }

    /**
     * Keeps a generated report file and returns where it is stored.
     */
    public function putExport(string $name, string $contents): string
    {
        $path = sprintf('exports/%s/%s/%s/%s', $this->tenantCode(), now()->format('Y-m'), Str::uuid(), $name);
        $this->disk()->put($path, $contents) ?: throw new ApiException('UPLOAD_FAILED', 'The file could not be saved. Try again.', 503);

        return $path;
    }

    /**
     * Checks a direct upload belongs to the caller and this use, and that the file is what it claims to be.
     */
    private function checkUploaded(User $user, string $purpose, string $key): string
    {
        $ticket = Cache::pull($this->ticketKey($key));
        if ($ticket === null || $ticket['user_id'] !== $user->id || $ticket['purpose'] !== $purpose || $ticket['tenant'] !== $this->tenantCode()) {
            throw new ApiException('UPLOAD_NOT_FOUND', 'The upload has expired or is not yours. Attach the file again.');
        }
        if (! $this->disk()->exists($key)) {
            throw new ApiException('UPLOAD_NOT_FOUND', 'The upload has expired or is not yours. Attach the file again.');
        }
        $rule = self::PURPOSES[$purpose];
        if ($this->disk()->size($key) > $rule['max_kb'] * 1024) {
            $this->disk()->delete($key);
            throw new ApiException('FILE_TOO_LARGE', 'The file is too large (at most :mb MB).', 422, ['mb' => $rule['max_kb'] / 1024]);
        }
        $bytes = (string) $this->disk()->get($key);
        $type = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) ?: '';
        if (! in_array($type, $rule['types'], true)) {
            $this->disk()->delete($key);
            throw new ApiException('UNSUPPORTED_FILE', 'That kind of file is not accepted here.');
        }

        return $bytes;
    }

    private function ticketKey(string $key): string
    {
        return 'upload-ticket:'.$key;
    }

    private function tenantCode(): string
    {
        return $this->tenancy->tenant()->code;
    }
}
