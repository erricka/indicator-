<?php

namespace App\Services;

use App\Models\Holiday;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Imports government public holidays from the public Nager.Date API.
 * Admins can edit or add holidays afterwards (dates sometimes change).
 */
class HolidayImporter
{
    /**
     * Adds the year's public holidays. A date the company already has a holiday on is
     * left alone (it may have been renamed or switched off); the same holiday only has
     * its local name refreshed.
     *
     * @return int Number of holidays added.
     */
    public function import(string $countryCode, int $year): int
    {
        $response = Http::timeout(15)
            ->retry(2, 500, throw: false)
            ->acceptJson()
            ->get("https://date.nager.at/api/v3/PublicHolidays/{$year}/".strtoupper($countryCode));

        if (! $response->successful()) {
            throw new RuntimeException("Public holidays for {$countryCode} {$year} could not be downloaded.");
        }

        $existing = Holiday::query()->whereYear('date', $year)->get()->groupBy(fn (Holiday $h) => $h->date->toDateString());
        $count = 0;
        foreach ($response->json() as $row) {
            $same = $existing->get($row['date'])?->firstWhere('name', $row['name']);
            if ($same) {
                $same->update(['local_name' => $row['localName'] ?? $same->local_name]);
            } elseif (! $existing->has($row['date'])) {
                Holiday::query()->create(['date' => $row['date'], 'name' => $row['name'], 'local_name' => $row['localName'] ?? null, 'type' => 'public', 'source' => 'import']);
                $existing->put($row['date'], collect());
                $count++;
            }
        }

        return $count;
    }
}
