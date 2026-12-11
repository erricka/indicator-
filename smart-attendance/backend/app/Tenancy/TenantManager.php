<?php

namespace App\Tenancy;

use App\Models\Tenant;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\DB;

/**
 * Points the `tenant` database connection at one company's database for the
 * rest of the request (or job / command).
 */
class TenantManager
{
    private ?Tenant $current = null;

    public function initialize(Tenant $tenant): void
    {
        if ($this->current?->is($tenant)) {
            return;
        }

        config(['database.connections.tenant.database' => $tenant->database]);
        DB::purge('tenant');
        DB::reconnect('tenant');

        $this->current = $tenant;
        Context::add('tenant', $tenant->code);
    }

    public function end(): void
    {
        DB::purge('tenant');
        config(['database.connections.tenant.database' => null]);
        $this->current = null;
        Context::forget('tenant');
    }

    public function current(): ?Tenant
    {
        return $this->current;
    }

    public function tenant(): Tenant
    {
        return $this->current ?? throw new \LogicException('No tenant is initialised.');
    }

    /**
     * Runs a callback inside each active tenant in turn, then switches back to
     * whichever tenant (if any) was active before.
     *
     * @param  callable(Tenant): void  $callback
     */
    public function runForEach(callable $callback, bool $activeOnly = true): void
    {
        $query = Tenant::query()->orderBy('code');
        if ($activeOnly) {
            $query->where('status', Tenant::STATUS_ACTIVE);
        }

        $previous = $this->current;
        try {
            foreach ($query->cursor() as $tenant) {
                $this->initialize($tenant);
                $callback($tenant);
            }
        } finally {
            $this->end();
            if ($previous !== null) {
                $this->initialize($previous);
            }
        }
    }
}
