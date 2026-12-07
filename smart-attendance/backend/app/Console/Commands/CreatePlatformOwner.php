<?php

namespace App\Console\Commands;

use App\Enums\PlatformRole;
use App\Models\SuperAdmin;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

/**
 * Creates the platform owner (super admin) who signs companies up, or gives an
 * existing one a new password. Run once after the first deploy.
 */
#[Signature('platform:owner {email : Sign-in email of the platform owner} {--name=Platform Owner : Display name} {--password= : Password (at least 10 characters); generated when left out} {--if-missing : Only create the account; leave an existing one (and its password) as it is}')]
#[Description('Create the platform owner (super admin) account, or reset its password')]
class CreatePlatformOwner extends Command
{
    public function handle(): int
    {
        $email = mb_strtolower(trim((string) $this->argument('email')));
        $given = $this->option('password');
        $password = is_string($given) && $given !== '' ? $given : Str::password(16, symbols: false);

        $validator = Validator::make(
            ['email' => $email, 'password' => $password, 'name' => $this->option('name')],
            ['email' => ['required', 'email'], 'password' => ['required', Password::min(10)], 'name' => ['required', 'string', 'max:100']],
        );
        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $error) {
                $this->components->error($error);
            }

            return self::FAILURE;
        }

        $owner = SuperAdmin::query()->whereRaw('lower(email) = ?', [$email])->first();
        if ($owner !== null && $this->option('if-missing')) {
            $this->components->info("Platform owner {$email} already exists.");

            return self::SUCCESS;
        }
        $created = $owner === null;
        $owner ??= new SuperAdmin(['email' => $email]);
        $owner->fill(['name' => $this->option('name'), 'password' => $password, 'role' => PlatformRole::Owner, 'all_tenants' => true, 'status' => SuperAdmin::STATUS_ACTIVE])->save();

        $this->components->info($created ? "Platform owner {$email} created." : "Password reset for {$email}.");
        if ($given === null || $given === '') {
            $this->components->twoColumnDetail('Password', $password);
            $this->components->warn('Store it safely: it is not shown again.');
        }

        return self::SUCCESS;
    }
}
