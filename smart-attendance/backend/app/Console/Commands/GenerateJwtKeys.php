<?php

namespace App\Console\Commands;

use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('jwt:keys {--force : Overwrite existing keys}')]
#[Description('Generate the RS256 key pair used to sign access tokens')]
class GenerateJwtKeys extends Command
{
    public function handle(): int
    {
        $dir = config('jwt.key_path');
        $private = $dir.'/private.pem';
        if (is_file($private) && ! $this->option('force')) {
            $this->components->info('Keys already exist. Use --force to replace them (signs out everyone).');

            return self::SUCCESS;
        }

        if (! is_dir($dir)) {
            mkdir($dir, 0700, true);
        }
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        file_put_contents($private, $pem);
        chmod($private, 0600);
        file_put_contents($dir.'/public.pem', openssl_pkey_get_details($key)['key']);

        $this->components->info("Keys written to {$dir}.");

        return self::SUCCESS;
    }
}
