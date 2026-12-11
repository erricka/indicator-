<?php

namespace App\Services;

use App\Models\Department;
use App\Models\EmploymentRecord;
use App\Models\Shift;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Keeps a person's job history in step with their record. Called from the
 * User model's events, so every path (HR edits, new companies, imports) is
 * covered. HR edits can say when a change took effect and why (using()).
 */
class EmploymentHistory
{
    private ?string $effectiveFrom = null;

    private ?string $reason = null;

    public function __construct(private TenantSettings $settings, private AuditTrail $audit) {}

    /**
     * Runs the callback with an effective date (YYYY-MM-DD) and reason for the changes it makes.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public function using(?string $effectiveFrom, ?string $reason, callable $callback): mixed
    {
        [$from, $why] = [$this->effectiveFrom, $this->reason];
        [$this->effectiveFrom, $this->reason] = [$effectiveFrom, $reason];
        try {
            return $callback();
        } finally {
            [$this->effectiveFrom, $this->reason] = [$from, $why];
        }
    }

    /**
     * The open period's start, so callers can refuse earlier effective dates up front.
     */
    public function currentStart(User $user): ?string
    {
        return EmploymentRecord::query()->where('user_id', $user->id)->whereNull('effective_to')->latest('effective_from')->value('effective_from')?->toDateString();
    }

    public function started(User $user): void
    {
        $from = $this->effectiveFrom ?? $user->hire_date?->toDateString() ?? $this->today();
        EmploymentRecord::query()->create($this->snapshot($user) + ['effective_from' => $from, 'reason' => $this->reason, 'changed_by' => $this->audit->companyActor()?->id]);
    }

    public function changed(User $user): void
    {
        if (array_intersect(EmploymentRecord::TRACKED, array_keys($user->getChanges())) === []) {
            return;
        }

        DB::connection('tenant')->transaction(function () use ($user) {
            $current = EmploymentRecord::query()->where('user_id', $user->id)->whereNull('effective_to')->latest('effective_from')->lockForUpdate()->first();
            $from = $this->effectiveFrom ?? $this->today();
            $row = $this->snapshot($user) + ['reason' => $this->reason, 'changed_by' => $this->audit->companyActor()?->id];
            if ($current === null) {
                EmploymentRecord::query()->create($row + ['effective_from' => $from]);

                return;
            }
            $start = $current->effective_from->toDateString();
            if ($from <= $start) {
                // A correction on the day the period started: the period itself is updated.
                $current->update($row);

                return;
            }
            $current->update(['effective_to' => CarbonImmutable::parse($from)->subDay()->toDateString()]);
            EmploymentRecord::query()->create($row + ['effective_from' => $from]);
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(User $user): array
    {
        return [
            'user_id' => $user->id,
            'department_id' => $user->department_id,
            'department_name' => $user->department_id ? Department::query()->whereKey($user->department_id)->value('name') : null,
            'position' => $user->position,
            // New records do not carry the database defaults (staff, active) yet.
            'role' => $user->role?->value ?? 'staff',
            'shift_id' => $user->shift_id,
            'shift_name' => $user->shift_id ? Shift::query()->whereKey($user->shift_id)->value('name') : null,
            'status' => $user->status ?? 'active',
        ];
    }

    private function today(): string
    {
        return CarbonImmutable::now($this->settings->timezone())->toDateString();
    }
}
