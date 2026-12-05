<?php

namespace App\Models\Concerns;

use App\Services\AuditTrail;
use Illuminate\Database\Eloquent\Model;

/**
 * Records every create, update and delete of the model in the audit log when a
 * signed-in person makes it (see App\Services\AuditTrail).
 */
trait Audited
{
    public static function bootAudited(): void
    {
        foreach (['created', 'updated', 'deleted'] as $event) {
            static::registerModelEvent($event, fn (Model $model) => app(AuditTrail::class)->modelChanged($event, $model));
        }
    }

    /**
     * Name used in the log's actions, e.g. "employee" in "employee.updated".
     */
    abstract public function auditName(): string;

    /**
     * What the log shows for the record, e.g. a person's name and ID.
     */
    public function auditLabel(): ?string
    {
        $name = $this->getAttribute('name');

        return is_string($name) && $name !== '' ? $name : (string) $this->getKey();
    }

    /**
     * Columns left out of the log (passwords and timestamps are always left out).
     *
     * @return list<string>
     */
    public function auditIgnored(): array
    {
        return [];
    }

    /**
     * Columns whose values are shown as "••••••".
     *
     * @return list<string>
     */
    public function auditMasked(): array
    {
        return [];
    }
}
