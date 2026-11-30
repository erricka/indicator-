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
     * @return int Number of holidays added or updated.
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

        $count = 0;
        foreach ($response->json() as $row) {
            Holiday::query()->updateOrCreate(
                ['date' => $row['date'], 'name' => $row['name']],
                ['local_name' => $row['localName'] ?? null, 'type' => 'public', 'source' => 'import'],
            );
            $count++;
        }

        return $count;
    }
}
