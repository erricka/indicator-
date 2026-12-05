<?php

namespace App\Console\Commands;

use App\Models\Tenant;
use App\Tenancy\TenantDatabase;
use App\Tenancy\TenantManager;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('tenants:migrate')]
#[Description('Run pending tenant migrations on every company database (run after each deploy)')]
class MigrateTenants extends Command
{
    public function handle(TenantManager $tenancy, TenantDatabase $databases): int
    {
        $tenancy->runForEach(function (Tenant $tenant) use ($databases) {
            $databases->migrate();
            $this->components->twoColumnDetail($tenant->code, 'migrated');
        }, activeOnly: false);

        return self::SUCCESS;
    }
}
