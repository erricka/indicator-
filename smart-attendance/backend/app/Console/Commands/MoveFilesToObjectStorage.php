<?php

namespace App\Console\Commands;

use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Support\Facades\Storage;

#[Signature('files:to-object-storage {--dry-run : Only count what would be copied}')]
#[Description('Copy files kept on the server disk (selfies, attachments, profile photos) into object storage, under the same paths. Safe to run again; the originals are left in place.')]
class MoveFilesToObjectStorage extends Command
{
    public function handle(): int
    {
        $pairs = [
            ['local', config('filesystems.files')],
            ['public', config('filesystems.public_files')],
        ];
        foreach ($pairs as [$from, $to]) {
            if ($from === $to) {
                $this->components->info("Disk \"{$from}\" is already where files are kept; nothing to copy.");

                continue;
            }
            $this->copy(Storage::disk($from), Storage::disk($to), "{$from} → {$to}");
        }

        return self::SUCCESS;
    }

    private function copy(Filesystem $source, Filesystem $target, string $label): void
    {
        $copied = 0;
        $skipped = 0;
        $files = collect(['selfies', 'leave-attachments', 'correction-attachments', 'avatars'])->flatMap(fn (string $dir) => $source->allFiles($dir));
        foreach ($files as $path) {
            if (str_starts_with(basename($path), '.') || $target->exists($path)) {
                $skipped++;

                continue;
            }
            if (! $this->option('dry-run')) {
                $stream = $source->readStream($path);
                $target->writeStream($path, $stream);
                is_resource($stream) && fclose($stream);
            }
            $copied++;
        }
        $this->components->info(sprintf('%s: %d copied%s, %d already there or skipped.', $label, $copied, $this->option('dry-run') ? ' (dry run)' : '', $skipped));
    }
}
