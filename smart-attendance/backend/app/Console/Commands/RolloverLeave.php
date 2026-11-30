<?php

namespace App\Console\Commands;

use App\Models\Tenant;
use App\Services\LeaveService;
use App\Tenancy\TenantManager;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('leave:rollover')]
#[Description('Create the current leave period for every employee in every company (yearly reset; history is kept)')]
class RolloverLeave extends Command
{
    public function handle(TenantManager $tenancy): int
    {
        $tenancy->runForEach(function (Tenant $tenant) {
            $created = app(LeaveService::class)->rollover();
            $this->components->twoColumnDetail($tenant->code, "{$created} new balances");
        });

        return self::SUCCESS;
    }
}
