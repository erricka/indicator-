<?php

namespace Tests\Feature;

use App\Models\AuditEntry;
use App\Models\LeaveBalance;
use App\Models\LeaveBalanceTransaction;
use App\Models\LeaveType;
use App\Services\LeaveLedger;
use App\Services\LeaveService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LeaveLedgerTest extends TestCase
{
    private const MIGRATION = 'database/migrations/tenant/2026_12_01_072013_create_leave_balance_transactions_table.php';

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake(['exp.host/*' => Http::response(['data' => []])]);
    }

    public function test_every_change_is_a_ledger_row_and_the_balance_always_matches_it(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->company();
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        $id = $this->actingAsTenantUser($staff)->postJson('/api/v1/leave/requests', [
            'leave_type_id' => $annual->id, 'start_date' => '2026-12-03', 'end_date' => '2026-12-04', 'reason' => 'Family visit',
        ])->assertCreated()->json('data.id');
        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/leave/requests/{$id}/approve")->assertOk();
        $this->actingAsTenantUser($admin)->postJson("/api/v1/leave/requests/{$id}/cancel")->assertOk();
        $balance = LeaveBalance::query()->where('user_id', $staff->id)->where('leave_type_id', $annual->id)->sole();
        $this->actingAsTenantUser($admin)->patchJson("/api/v1/leave/balances/{$balance->id}", ['entitled_days' => 20, 'reason' => 'Two days carried over from last year'])
            ->assertOk()->assertJsonPath('data.entitled_days', 20);

        $this->assertTrue(app(LeaveLedger::class)->consistent($balance));
        $history = $this->actingAsTenantUser($staff)->getJson("/api/v1/leave/balances/{$balance->id}/history")->assertOk();
        $history->assertJsonPath('data.entitled', 20)->assertJsonPath('data.used', 0);
        $this->assertSame(['grant', 'use', 'return', 'adjustment'], array_column($history->json('data.transactions'), 'kind'));
        $this->assertEquals([18, -2, 2, 2], array_column($history->json('data.transactions'), 'days'));
        $this->assertEquals([18, 16, 18, 20], array_column($history->json('data.transactions'), 'remaining_after'));
        $history->assertJsonPath('data.transactions.1.actor.name', 'Sam Supervisor')
            ->assertJsonPath('data.transactions.1.request.start_date', '2026-12-03')
            ->assertJsonPath('data.transactions.2.actor.name', 'Ada Admin')
            ->assertJsonPath('data.transactions.3.reason', 'Two days carried over from last year');
        // The adjustment is also in the company audit log.
        $this->assertSame(['entitled_days' => 18], AuditEntry::query()->where('action', 'leave_balance.adjusted')->sole()->before);
    }

    public function test_adjustments_need_a_reason_and_histories_are_private(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->company();
        $this->actingAsTenantUser($admin)->getJson("/api/v1/leave/balances?user_id={$staff->id}")->assertOk();
        $balance = LeaveBalance::query()->where('user_id', $staff->id)->firstOrFail();
        $adminBalance = LeaveBalance::query()->where('user_id', $admin->id)->first()
            ?? app(LeaveService::class)->balance($admin, LeaveType::query()->firstOrFail(), now()->toImmutable());

        $this->actingAsTenantUser($admin)->patchJson("/api/v1/leave/balances/{$balance->id}", ['entitled_days' => 20])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->actingAsTenantUser($supervisor)->patchJson("/api/v1/leave/balances/{$balance->id}", ['entitled_days' => 30, 'reason' => 'x'])->assertForbidden();
        $this->actingAsTenantUser($supervisor)->getJson("/api/v1/leave/balances/{$balance->id}/history")->assertOk();
        $this->actingAsTenantUser($staff)->getJson("/api/v1/leave/balances/{$adminBalance->id}/history")->assertForbidden();
        $this->assertSame(0, LeaveBalanceTransaction::query()->where('kind', 'adjustment')->count());
    }

    public function test_changing_a_leave_types_yearly_days_is_recorded_on_current_balances(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $sick = LeaveType::query()->where('code', 'sick')->firstOrFail();
        $this->actingAsTenantUser($admin)->getJson("/api/v1/leave/balances?user_id={$staff->id}")->assertOk();

        $this->actingAsTenantUser($admin)->patchJson("/api/v1/leave/types/{$sick->id}", ['days_per_year' => 10])->assertOk();

        $row = LeaveBalanceTransaction::query()->where('user_id', $staff->id)->where('kind', 'policy')->sole();
        $this->assertEquals(3, $row->days);
        $this->assertSame('Sick leave: 10 days per year', $row->reason);
        LeaveBalance::query()->each(fn (LeaveBalance $b) => $this->assertTrue(app(LeaveLedger::class)->consistent($b)));
    }

    public function test_a_new_leave_year_opens_with_its_own_grant_and_old_rows_stay(): void
    {
        ['staff' => $staff] = $this->company();
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $this->at('2026-12-02 09:00');
        Artisan::call('leave:rollover');
        $before = LeaveBalanceTransaction::query()->where('user_id', $staff->id)->orderBy('id')->get(['id', 'days'])->toArray();

        $this->at('2027-01-02 09:00');
        Artisan::call('leave:rollover');

        $new = LeaveBalance::query()->where('user_id', $staff->id)->where('leave_type_id', $annual->id)->whereDate('period_start', '2027-01-01')->sole();
        $this->assertSame('grant', LeaveBalanceTransaction::query()->where('leave_balance_id', $new->id)->sole()->kind);
        $this->assertSame($before, LeaveBalanceTransaction::query()->where('user_id', $staff->id)->whereKey(array_column($before, 'id'))->orderBy('id')->get(['id', 'days'])->toArray());
    }

    public function test_balances_from_before_the_ledger_get_opening_entries(): void
    {
        ['staff' => $staff] = $this->company();
        $annual = LeaveType::query()->where('code', 'annual')->firstOrFail();
        $balance = app(LeaveService::class)->balance($staff, $annual, now()->toImmutable());
        $migrate = fn (string $command) => Artisan::call($command, ['--database' => 'tenant', '--path' => self::MIGRATION, '--force' => true]);

        $migrate('migrate:rollback');
        DB::connection('tenant')->table('leave_balances')->where('id', $balance->id)->update(['entitled_days' => 18, 'used_days' => 4.5]);
        $migrate('migrate');

        $rows = LeaveBalanceTransaction::query()->where('leave_balance_id', $balance->id)->orderBy('id')->get();
        $this->assertSame(['opening', 'opening_use'], $rows->pluck('kind')->all());
        $this->assertEquals([18, -4.5], $rows->pluck('days')->all());
        $this->assertTrue(app(LeaveLedger::class)->consistent($balance));
    }
}
