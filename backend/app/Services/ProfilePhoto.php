<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Tenancy\TenantManager;
use GdImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Profile photos: cropped to a square, resized to 512 px and re-encoded as JPEG,
 * which also drops everything the camera wrote into the file (GPS position
 * included). Stored on the public disk under the company's own folder with an
 * unguessable name, so they load anywhere an <img> can.
 */
class ProfilePhoto
{
    public const SIZE = 512;

    public function __construct(private TenantManager $tenancy, private AuditTrail $audit) {}

    public function set(User $user, UploadedFile $file): void
    {
        $source = @imagecreatefromstring((string) file_get_contents($file->getRealPath()));
        if (! $source instanceof GdImage) {
            throw new ApiException('UNREADABLE_PHOTO', 'That photo could not be read. Use a JPG, PNG or WebP picture.');
        }
        $side = min(imagesx($source), imagesy($source));
        $square = imagecreatetruecolor(self::SIZE, self::SIZE);
        imagefill($square, 0, 0, (int) imagecolorallocate($square, 255, 255, 255));
        imagecopyresampled($square, $source, 0, 0, intdiv(imagesx($source) - $side, 2), intdiv(imagesy($source) - $side, 2), self::SIZE, self::SIZE, $side, $side);
        ob_start();
        imagejpeg($square, null, 85);
        $jpeg = (string) ob_get_clean();

        $path = 'avatars/'.$this->tenancy->tenant()->code.'/'.Str::random(40).'.jpg';
        if (! Storage::disk('public')->put($path, $jpeg, 'public')) {
            throw new ApiException('PHOTO_STORAGE_FAILED', 'Could not save the photo. Please try again.', 500);
        }
        $old = $user->avatar_path;
        $this->audit->quietly(fn () => $user->forceFill(['avatar_path' => $path])->save());
        if ($old) {
            Storage::disk('public')->delete($old);
        }
        $this->audit->record('employee.photo_changed', $user);
    }

    public function remove(User $user): void
    {
        if (! $user->avatar_path) {
            return;
        }
        Storage::disk('public')->delete($user->avatar_path);
        $this->audit->quietly(fn () => $user->forceFill(['avatar_path' => null])->save());
        $this->audit->record('employee.photo_removed', $user);
    }
}
