<?php

namespace App\Services;

use App\Models\LeaveBalance;
use App\Models\LeaveBalanceTransaction;
use App\Models\LeaveRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * The only place leave balances change. Every change adds a ledger row (who,
 * when, why, which request) and updates the balance in the same transaction,
 * so entitled days = sum of entitlement rows and used days = -(sum of usage rows).
 */
class LeaveLedger
{
    /**
     * A new leave year: the yearly entitlement.
     */
    public function opened(LeaveBalance $balance): void
    {
        $this->add($balance, 'grant', (float) $balance->entitled_days);
    }

    /**
     * Sets the entitlement to a new total and records the difference.
     * `policy` is used when the leave type's yearly days change for everyone.
     */
    public function adjust(LeaveBalance $balance, float $entitled, ?User $actor, ?string $reason, string $kind = 'adjustment'): ?LeaveBalanceTransaction
    {
        return DB::connection('tenant')->transaction(function () use ($balance, $entitled, $actor, $reason, $kind) {
            $locked = LeaveBalance::query()->lockForUpdate()->findOrFail($balance->id);
            $delta = round($entitled - (float) $locked->entitled_days, 2);
            if ($delta == 0.0) {
                return null;
            }
            $locked->forceFill(['entitled_days' => $entitled])->save();
            $balance->setRawAttributes($locked->getAttributes(), true);

            return $this->add($locked, $kind, $delta, null, $actor, $reason);
        });
    }

    /**
     * Approved leave takes its days from the balance.
     */
    public function use(LeaveBalance $balance, float $days, ?LeaveRequest $request, ?User $actor, ?string $reason = null): void
    {
        DB::connection('tenant')->transaction(function () use ($balance, $days, $request, $actor, $reason) {
            $locked = LeaveBalance::query()->lockForUpdate()->findOrFail($balance->id);
            $locked->forceFill(['used_days' => round((float) $locked->used_days + $days, 2)])->save();
            $balance->setRawAttributes($locked->getAttributes(), true);
            $this->add($locked, 'use', -$days, $request, $actor, $reason);
        });
    }

    /**
     * Cancelled or revoked leave gives its days back (never more than were used).
     *
     * @return float The days given back.
     */
    public function giveBack(LeaveBalance $balance, float $days, ?LeaveRequest $request, ?User $actor): float
    {
        return DB::connection('tenant')->transaction(function () use ($balance, $days, $request, $actor) {
            $locked = LeaveBalance::query()->lockForUpdate()->findOrFail($balance->id);
            $back = round(min($days, (float) $locked->used_days), 2);
            if ($back <= 0) {
                return 0.0;
            }
            $locked->forceFill(['used_days' => round((float) $locked->used_days - $back, 2)])->save();
            $balance->setRawAttributes($locked->getAttributes(), true);
            $this->add($locked, 'return', $back, $request, $actor);

            return $back;
        });
    }

    /**
     * Whether the balance's totals equal its ledger (used by tests and checks).
     */
    public function consistent(LeaveBalance $balance): bool
    {
        $rows = LeaveBalanceTransaction::query()->where('leave_balance_id', $balance->id)->get(['kind', 'days']);
        $entitled = round($rows->whereIn('kind', LeaveBalanceTransaction::ENTITLEMENT_KINDS)->sum('days'), 2);
        $used = round(-$rows->whereNotIn('kind', LeaveBalanceTransaction::ENTITLEMENT_KINDS)->sum('days'), 2);
        $fresh = $balance->fresh();

        return $fresh !== null && $entitled === round((float) $fresh->entitled_days, 2) && $used === round((float) $fresh->used_days, 2);
    }

    private function add(LeaveBalance $balance, string $kind, float $days, ?LeaveRequest $request = null, ?User $actor = null, ?string $reason = null): LeaveBalanceTransaction
    {
        return LeaveBalanceTransaction::query()->create([
            'leave_balance_id' => $balance->id,
            'user_id' => $balance->user_id,
            'leave_type_id' => $balance->leave_type_id,
            'kind' => $kind,
            'days' => round($days, 2),
            'leave_request_id' => $request?->id,
            'reason' => $reason,
            'actor_id' => $actor?->id,
        ]);
    }
}
