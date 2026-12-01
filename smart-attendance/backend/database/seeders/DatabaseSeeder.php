<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * The central database holds no seed data: companies are created through the
 * platform API, each with its own database and defaults (see TenantProvisioner).
 *
 * - First platform owner: `php artisan platform:owner you@example.com`
 * - Sample company with a month of data: `php artisan demo:seed`
 */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->command?->info('Nothing to seed. Use `php artisan platform:owner <email>` or `php artisan demo:seed`.');
    }
}
