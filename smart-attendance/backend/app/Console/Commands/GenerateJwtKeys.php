<?php

namespace App\Console\Commands;

use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The RS256 key pair that signs access tokens. The files under storage/jwt are
 * what the API reads; an encrypted copy in the central database (platform_keys)
 * brings the same keys back when the files are gone (a host without a persistent
 * disk, a fresh container, a restored server), so nobody is signed out.
 */
#[Signature('jwt:keys {--force : Replace the keys (signs out everyone)}')]
#[Description('Generate the RS256 key pair used to sign access tokens, or restore it from the database')]
class GenerateJwtKeys extends Command
{
    private const NAME = 'jwt';

    public function handle(): int
    {
        $dir = config('jwt.key_path');
        $private = $dir.'/private.pem';
        $public = $dir.'/public.pem';
        if (! is_dir($dir)) {
            mkdir($dir, 0700, true);
        }

        if (! $this->option('force')) {
            if (is_file($private) && is_file($public)) {
                $this->remember((string) file_get_contents($private), (string) file_get_contents($public));
                $this->components->info('Keys already exist. Use --force to replace them (signs out everyone).');

                return self::SUCCESS;
            }
            if ($stored = $this->stored()) {
                $this->write($private, $public, $stored['private'], $stored['public']);
                $this->components->info("Keys restored from the database to {$dir}.");

                return self::SUCCESS;
            }
        }

        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        $publicPem = openssl_pkey_get_details($key)['key'];
        $this->write($private, $public, $pem, $publicPem);
        $this->remember($pem, $publicPem, overwrite: true);
        $this->components->info("Keys written to {$dir}.");

        return self::SUCCESS;
    }

    private function write(string $privatePath, string $publicPath, string $private, string $public): void
    {
        file_put_contents($privatePath, $private);
        chmod($privatePath, 0600);
        file_put_contents($publicPath, $public);
    }

    /**
     * @return array{private: string, public: string}|null
     */
    private function stored(): ?array
    {
        try {
            $value = DB::connection('central')->table('platform_keys')->where('name', self::NAME)->value('value');
            $keys = $value ? json_decode(Crypt::decryptString($value), true) : null;
        } catch (DecryptException) {
            $this->components->warn('The stored keys cannot be read with this APP_KEY; new keys will be made.');

            return null;
        } catch (Throwable) {
            return null;   // database not migrated yet
        }

        return is_array($keys) && isset($keys['private'], $keys['public']) ? $keys : null;
    }

    private function remember(string $private, string $public, bool $overwrite = false): void
    {
        try {
            $table = DB::connection('central')->table('platform_keys');
            if (! $overwrite && $table->where('name', self::NAME)->exists()) {
                return;
            }
            $value = Crypt::encryptString((string) json_encode(['private' => $private, 'public' => $public]));
            $table->updateOrInsert(['name' => self::NAME], ['value' => $value, 'updated_at' => now(), 'created_at' => now()]);
        } catch (Throwable $e) {
            $this->components->warn('Could not keep a copy of the keys in the database: '.$e->getMessage());
        }
    }
}
