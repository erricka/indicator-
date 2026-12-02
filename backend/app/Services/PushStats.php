<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Counts push notifications per company per day (central `push_stats`), so the
 * platform owner can see when delivery starts failing.
 */
class PushStats
{
    public function add(string $tenantId, int $sent = 0, int $failed = 0, int $gone = 0): void
    {
        if ($sent + $failed + $gone === 0) {
            return;
        }
        DB::connection('central')->table('push_stats')->upsert(
            [['tenant_id' => $tenantId, 'date' => now()->toDateString(), 'sent' => $sent, 'failed' => $failed, 'gone' => $gone]],
            ['tenant_id', 'date'],
            [
                'sent' => DB::raw('push_stats.sent + excluded.sent'),
                'failed' => DB::raw('push_stats.failed + excluded.failed'),
                'gone' => DB::raw('push_stats.gone + excluded.gone'),
            ],
        );
    }
}
