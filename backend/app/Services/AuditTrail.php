<?php

namespace App\Services;

use App\Models\AuditEntry;
use App\Models\Concerns\Audited;
use App\Models\PlatformAuditEntry;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Contracts\Auth\Factory as AuthFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Writes the audit log: company changes to `audit_logs` in the company
 * database, platform owner changes to `platform_audit_logs` in the central one.
 *
 * Only actions by a signed-in person are recorded. Background work (leave
 * renewal, reminders) and setting up a new company are not admin actions and
 * leave no entries. Models opt in with the Audited trait; other actions call
 * record() directly.
 */
class AuditTrail
{
    private int $muted = 0;

    private User|SuperAdmin|null $actingAs = null;

    public function __construct(private AuthFactory $auth) {}

    /**
     * Runs the callback without automatic entries, e.g. an import recorded as one entry.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public function quietly(callable $callback): mixed
    {
        $this->muted++;
        try {
            return $callback();
        } finally {
            $this->muted--;
        }
    }

    /**
     * Records an action that is more than one record change (a password reset,
     * an import, an announcement, changed site assignments…).
     *
     * @param  array<string, mixed>|null  $before
     * @param  array<string, mixed>|null  $after
     */
    public function record(string $action, ?Model $subject = null, ?array $before = null, ?array $after = null, ?string $label = null): void
    {
        $actor = $this->actor();
        $central = $subject !== null ? $subject->getConnectionName() === 'central' : $actor instanceof SuperAdmin;

        $entry = [
            'actor_id' => $actor?->getKey(),
            'actor_name' => $actor?->getAttribute('name'),
            'action' => $action,
            'subject_type' => $subject !== null ? $this->subjectType($subject) : null,
            'subject_id' => $subject !== null ? (string) $subject->getKey() : null,
            'subject_label' => $label ?? ($subject !== null ? $this->subjectLabel($subject) : null),
            'before' => $before,
            'after' => $after,
            'ip' => $this->request()?->ip(),
            'user_agent' => Str::limit((string) $this->request()?->userAgent(), 250, ''),
        ];

        if ($central) {
            if ($actor instanceof SuperAdmin) {
                PlatformAuditEntry::query()->create($entry + ['tenant_id' => $subject instanceof Tenant ? $subject->getKey() : null]);
            }

            return;
        }
        if ($actor instanceof User) {
            AuditEntry::query()->create($entry);
        }
    }

    /**
     * Called by the Audited trait after a record is created, updated or deleted.
     */
    public function modelChanged(string $event, Model $model): void
    {
        if ($this->muted > 0 || $this->actor() === null) {
            return;
        }

        if ($event === 'updated') {
            $keys = array_diff(array_keys($model->getChanges()), $this->ignored($model));
            if ($keys === []) {
                return;
            }
            $before = $this->values($model, array_intersect_key($model->getRawOriginal(), array_flip($keys)));
            $after = $this->values($model, array_intersect_key($model->getAttributes(), array_flip($keys)));
            $this->record($this->subjectType($model).'.updated', $model, $before, $after);

            return;
        }

        $snapshot = $this->values($model, array_diff_key($model->getAttributes(), array_flip($this->ignored($model))));
        $this->record(
            $this->subjectType($model).'.'.$event,
            $model,
            $event === 'deleted' ? $snapshot : null,
            $event === 'created' ? $snapshot : null,
        );
    }

    /**
     * Stored values made readable: JSON columns decoded, secrets masked.
     *
     * @param  array<string, mixed>  $raw
     * @return array<string, mixed>
     */
    private function values(Model $model, array $raw): array
    {
        $masked = in_array(Audited::class, class_uses_recursive($model), true) ? $model->auditMasked() : [];
        $out = [];
        foreach ($raw as $key => $value) {
            if (in_array($key, $masked, true)) {
                $out[$key] = $value === null || $value === '' ? null : '••••••';

                continue;
            }
            $decoded = is_string($value) && $model->hasCast($key, ['array', 'json', 'object', 'collection', 'encrypted:array', 'encrypted:json'])
                ? json_decode($value, true)
                : $value;
            $out[$key] = $decoded;
        }
        ksort($out);

        return $out;
    }

    /**
     * @return list<string>
     */
    private function ignored(Model $model): array
    {
        $own = in_array(Audited::class, class_uses_recursive($model), true) ? $model->auditIgnored() : [];

        return [...$own, 'password', 'remember_token', 'created_at', 'updated_at', 'deleted_at'];
    }

    private function subjectType(Model $model): string
    {
        return in_array(Audited::class, class_uses_recursive($model), true) ? $model->auditName() : Str::snake(class_basename($model));
    }

    private function subjectLabel(Model $model): ?string
    {
        if (in_array(Audited::class, class_uses_recursive($model), true)) {
            return $model->auditLabel();
        }

        return $model->getAttribute('name') ?? (string) $model->getKey();
    }

    /**
     * The company person signed in for this request, if any.
     */
    public function companyActor(): ?User
    {
        $actor = $this->actor();

        return $actor instanceof User ? $actor : null;
    }

    private function request(): ?Request
    {
        return app()->bound('request') ? app('request') : null;
    }

    /**
     * The person already signed in for this request. Never starts sign-in on
     * its own, so model events outside a request stay side-effect free.
     */
    /**
     * Records on behalf of someone who is not signed in (for example a person
     * resetting their own password with an emailed code).
     */
    public function actingAs(User|SuperAdmin $actor, callable $callback): mixed
    {
        $previous = $this->actingAs;
        $this->actingAs = $actor;
        try {
            return $callback();
        } finally {
            $this->actingAs = $previous;
        }
    }

    private function actor(): User|SuperAdmin|null
    {
        if ($this->actingAs !== null) {
            return $this->actingAs;
        }
        $guard = $this->auth->guard();
        $user = $guard->hasUser() ? $guard->user() : null;

        return $user instanceof User || $user instanceof SuperAdmin ? $user : null;
    }
}
