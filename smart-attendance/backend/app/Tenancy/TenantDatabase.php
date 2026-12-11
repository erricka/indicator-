<?php

namespace App\Tenancy;

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Creates, migrates and drops tenant databases on the Postgres server.
 */
class TenantDatabase
{
    /**
     * Database name for a tenant code, e.g. "acme" → "tenant_acme".
     */
    public function nameFor(string $code): string
    {
        $name = config('tenancy.database_prefix').str_replace('-', '_', $code);
        $this->assertSafe($name);

        return $name;
    }

    public function create(string $name): void
    {
        $this->assertSafe($name);
        $template = config('tenancy.template_database');
        if (is_string($template) && $template !== '') {
            $this->assertSafe($template);
            DB::connection('central')->statement('CREATE DATABASE "'.$name.'" TEMPLATE "'.$template.'"');

            return;
        }
        DB::connection('central')->statement('CREATE DATABASE "'.$name.'"');
    }

    public function drop(string $name): void
    {
        $this->assertSafe($name);
        DB::connection('central')->statement('DROP DATABASE IF EXISTS "'.$name.'" WITH (FORCE)');
    }

    public function exists(string $name): bool
    {
        return DB::connection('central')
            ->table('pg_database')
            ->where('datname', $name)
            ->exists();
    }

    /**
     * Runs the tenant migrations against the currently initialised tenant.
     */
    public function migrate(): void
    {
        Artisan::call('migrate', [
            '--database' => 'tenant',
            '--path' => 'database/migrations/tenant',
            '--force' => true,
        ]);
    }

    /**
     * Database names are interpolated into DDL, so they must be strictly safe.
     */
    private function assertSafe(string $name): void
    {
        if (! preg_match('/^[a-z][a-z0-9_]{2,62}$/', $name)) {
            throw new InvalidArgumentException("Unsafe database name [{$name}].");
        }
    }
}
