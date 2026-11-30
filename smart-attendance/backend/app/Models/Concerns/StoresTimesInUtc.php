<?php

namespace App\Models\Concerns;

/**
 * Times are worked out in each company's own timezone, but Postgres
 * `timestamp` columns carry no zone. Eloquent would write the local wall-clock
 * time as-is, so convert every datetime to UTC before it is stored.
 */
trait StoresTimesInUtc
{
    public function fromDateTime(mixed $value): ?string
    {
        return empty($value) ? $value : $this->asDateTime($value)->utc()->format($this->getDateFormat());
    }
}
