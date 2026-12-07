<?php

namespace App\Services;

use App\Exceptions\HolidaysNotPublished;
use App\Models\Holiday;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Imports government public holidays. Cambodia's come from the National Bank
 * of Cambodia's list (nbc.gov.kh, English and Khmer names); other countries'
 * from the public Nager.Date API. Admins can edit or add holidays afterwards.
 */
class HolidayImporter
{
    public const NBC_URL = 'https://nbc.gov.kh/{lang}/news/public-holiday';

    /** Holidays from an earlier source that the National Bank's list replaces. */
    public const OLD_SOURCE = 'import';

    /**
     * Adds the year's public holidays. A date the company already has a holiday on is
     * left alone (it may have been renamed or switched off); the same holiday only has
     * its local name refreshed.
     *
     * @return int Number of holidays added.
     *
     * @throws HolidaysNotPublished When the year's list is not out yet.
     */
    public function import(string $countryCode, int $year): int
    {
        $isCambodia = strtoupper($countryCode) === 'KH';
        $rows = $isCambodia ? $this->fromNbc($year) : $this->fromNager($countryCode, $year);
        $source = $isCambodia ? 'nbc' : self::OLD_SOURCE;
        $switchedOff = [];

        if ($isCambodia) {
            // The National Bank's list is the official one: upcoming holidays taken from
            // the old source make way for it (past days stay, so reports do not change).
            $old = Holiday::query()->whereYear('date', $year)->where('source', self::OLD_SOURCE)
                ->whereDate('date', '>=', CarbonImmutable::today()->toDateString())->get();
            $switchedOff = $old->where('active', false)->map(fn (Holiday $h) => $h->date->toDateString())->all();
            $old->each->delete();
        }

        $existing = Holiday::query()->whereYear('date', $year)->get()->groupBy(fn (Holiday $h) => $h->date->toDateString());
        $count = 0;
        foreach ($rows as $row) {
            $same = $existing->get($row['date'])?->firstWhere('name', $row['name']);
            if ($same) {
                $same->update(['local_name' => $row['local_name'] ?? $same->local_name]);
            } elseif (! $existing->has($row['date'])) {
                Holiday::query()->create([
                    'date' => $row['date'], 'name' => $row['name'], 'local_name' => $row['local_name'] ?? null,
                    'type' => 'public', 'source' => $source, 'active' => ! in_array($row['date'], $switchedOff, true),
                ]);
                $existing->put($row['date'], collect());
                $count++;
            }
        }

        return $count;
    }

    /**
     * The National Bank of Cambodia's "Annual Public Holidays" page, which lists
     * the current year: "14-15-16 April : Khmer New Year", one line per holiday.
     *
     * @return list<array{date: string, name: string, local_name: ?string}>
     */
    private function fromNbc(int $year): array
    {
        [$listYear, $english] = $this->nbcPage('en');
        if ($listYear !== $year) {
            throw new HolidaysNotPublished("The National Bank of Cambodia has not published the {$year} public holidays yet (its list is for {$listYear}).");
        }
        // The Khmer page lists the same holidays in the same order.
        try {
            [, $khmer] = $this->nbcPage('km');
        } catch (RuntimeException) {
            $khmer = [];
        }
        $localNames = count($khmer) === count($english) ? array_column($khmer, 'name') : [];

        $rows = [];
        foreach ($english as $i => ['when' => $when, 'name' => $name]) {
            foreach ($this->dates($when, $year) as $date) {
                $rows[] = ['date' => $date, 'name' => $name, 'local_name' => $localNames[$i] ?? null];
            }
        }
        if ($rows === []) {
            throw new RuntimeException('The National Bank of Cambodia holiday list could not be read.');
        }

        return $rows;
    }

    /**
     * @return array{0: int, 1: list<array{when: string, name: string}>}
     */
    private function nbcPage(string $lang): array
    {
        $response = Http::timeout(20)->retry(2, 500, throw: false)
            ->withHeaders(['User-Agent' => 'Mozilla/5.0 (compatible; attendance-app holiday import)'])
            ->get(str_replace('{lang}', $lang, self::NBC_URL));
        if (! $response->successful()) {
            throw new RuntimeException('The National Bank of Cambodia holiday list could not be downloaded.');
        }
        $html = $response->body();

        // <h1>Annual Public Holidays 2026</h1> (Khmer page: ២០២៦), then <dt>date</dt> … <dd>name</dd>.
        if (! preg_match('#<h1[^>]*>(.*?)</h1>(.*)#su', $html, $page)) {
            throw new RuntimeException('The National Bank of Cambodia holiday list could not be read.');
        }
        $digits = strtr($this->text($page[1]), array_combine(['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'], array_map('strval', range(0, 9))));
        if (! preg_match('/(20\d\d)/', $digits, $year)) {
            throw new RuntimeException('The National Bank of Cambodia holiday list has no year.');
        }
        preg_match_all('#<dt[^>]*>(.*?)</dt>.*?<dd[^>]*>(.*?)</dd>#su', $page[2], $items, PREG_SET_ORDER);

        return [(int) $year[1], array_map(fn ($m) => ['when' => $this->text($m[1]), 'name' => $this->text($m[2])], $items)];
    }

    /**
     * "14-15-16 April" → 2026-04-14, 2026-04-15, 2026-04-16; "30 April - 01 May" works too.
     *
     * @return list<string>
     */
    private function dates(string $when, int $year): array
    {
        preg_match_all('/(\d{1,2})\s*([A-Za-z]+)?/', $when, $parts, PREG_SET_ORDER);
        $dates = [];
        $pending = [];
        foreach ($parts as $part) {
            $pending[] = (int) $part[1];
            if (! empty($part[2])) {
                $month = date_parse($part[2].' 1 2000')['month'];
                if (! $month) {
                    continue;
                }
                foreach ($pending as $day) {
                    if (checkdate($month, $day, $year)) {
                        $dates[] = sprintf('%04d-%02d-%02d', $year, $month, $day);
                    }
                }
                $pending = [];
            }
        }

        return $dates;
    }

    private function text(string $html): string
    {
        return trim(preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8')) ?? '');
    }

    /**
     * @return list<array{date: string, name: string, local_name: ?string}>
     */
    private function fromNager(string $countryCode, int $year): array
    {
        $response = Http::timeout(15)
            ->retry(2, 500, throw: false)
            ->acceptJson()
            ->get("https://date.nager.at/api/v3/PublicHolidays/{$year}/".strtoupper($countryCode));

        if (! $response->successful()) {
            throw new RuntimeException("Public holidays for {$countryCode} {$year} could not be downloaded.");
        }

        return array_map(fn (array $row) => ['date' => $row['date'], 'name' => $row['name'], 'local_name' => $row['localName'] ?? null], $response->json());
    }
}
