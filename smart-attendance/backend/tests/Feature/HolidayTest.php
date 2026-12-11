<?php

namespace Tests\Feature;

use App\Models\Holiday;
use App\Services\TenantSettings;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class HolidayTest extends TestCase
{
    /**
     * The National Bank of Cambodia's holiday page, as it is laid out.
     *
     * @param  array<string, string>  $items  "14-15-16 April" => "Khmer New Year"
     */
    private function nbc(int $year, array $items, bool $khmer = false): string
    {
        $title = $khmer ? 'ថ្ងៃឈប់សម្រាកប្រចាំឆ្នាំ '.strtr((string) $year, ['0' => '០', '1' => '១', '2' => '២', '6' => '៦', '7' => '៧']) : "Annual Public Holidays {$year}";
        $rows = collect($items)->map(fn ($name, $when) => '<div class="col-span-3"><dt class="x"><strong>'.$when.'</strong></dt><span aria-hidden="true">:</span><dd class="m-0"><span>'.htmlspecialchars($name).'</span></dd></div>')->implode('');

        return "<html><head><title>{$title} | NBC</title></head><body><nav><a href=\"/en/news\">News</a></nav><h1 class=\"t\">{$title}</h1><section><dl class=\"grid\">{$rows}</dl></section><footer>No. 88 Street 102</footer></body></html>";
    }

    /**
     * @param  array<string, array{0: string, 1: string}>  $items  "07 January" => ["Victory over Genocide Day", "ទិវាជ័យជម្នះ"]
     */
    private function fakeNbc(int $year, array $items): void
    {
        Http::fake([
            'nbc.gov.kh/en/*' => Http::response($this->nbc($year, array_map(fn ($i) => $i[0], $items))),
            'nbc.gov.kh/km/*' => Http::response($this->nbc($year, array_map(fn ($i) => $i[1], $items), khmer: true)),
        ]);
    }

    public function test_a_switched_off_holiday_is_an_ordinary_working_day(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $api = $this->actingAsTenantUser($admin);
        $id = $api->postJson('/api/v1/holidays', ['date' => '2026-12-10', 'name' => 'Human Rights Day'])->assertCreated()->json('data.id');
        $this->at('2026-12-11 09:00');
        $status = fn () => $api->getJson("/api/v1/reports/grid?from=2026-12-10&to=2026-12-10&user_id={$staff->id}")->assertOk()->json('data.0.days.0.status');

        $this->assertSame('holiday', $status());
        $api->patchJson("/api/v1/holidays/{$id}", ['active' => false])->assertOk()->assertJsonPath('data.active', false);
        $this->assertSame('absent', $status());
        $api->getJson('/api/v1/holidays?year=2026')->assertJsonPath('data.0.active', false);   // still listed, so it can be switched back on
    }

    public function test_importing_again_keeps_the_companys_own_changes(): void
    {
        ['admin' => $admin] = $this->company();
        $this->fakeNbc(2027, [
            '01 January' => ["International New Year's Day", 'ទិវាចូលឆ្នាំសកល'],
            '07 January' => ['Victory over Genocide Day', 'ទិវាជ័យជម្នះ'],
            '01 May' => ['International Labour Day', 'ទិវាពលកម្មអន្តរជាតិ'],
        ]);
        $api = $this->actingAsTenantUser($admin);
        $api->postJson('/api/v1/holidays/import', ['year' => 2027])->assertOk()->assertJsonPath('imported', 3);

        $victory = Holiday::query()->whereDate('date', '2027-01-07')->sole();
        $labour = Holiday::query()->whereDate('date', '2027-05-01')->sole();
        $api->patchJson("/api/v1/holidays/{$victory->id}", ['name' => 'Victory Day'])->assertOk();
        $api->patchJson("/api/v1/holidays/{$labour->id}", ['active' => false])->assertOk();

        $api->postJson('/api/v1/holidays/import', ['year' => 2027])->assertOk()->assertJsonPath('imported', 0);
        $this->assertSame(3, Holiday::query()->count());
        $this->assertSame('Victory Day', $victory->fresh()->name);
        $this->assertFalse($labour->fresh()->active);
    }

    public function test_cambodian_holidays_come_from_the_national_banks_list(): void
    {
        ['admin' => $admin] = $this->company();
        $this->fakeNbc(2026, [
            '07 January' => ['Victory over Genocide Day', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'],
            '14-15-16 April' => ['Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ'],
            '15 October' => ['Commemoration Day of His Majesty the Late King-Father Norodom Sihanouk, "Preah Borom Ratanakk Kaudh"', 'ទិវាប្រារព្ឋពិធីគោរពព្រះវិញ្ញាណក្ខន្ឋ'],
            '29 December' => ['Peace in Cambodia Day', 'ទិវាសន្តិភាពនៅកម្ពុជា'],
        ]);
        $this->actingAsTenantUser($admin)->postJson('/api/v1/holidays/import', ['year' => 2026])->assertOk()->assertJsonPath('imported', 6);

        $this->assertSame(['2026-01-07', '2026-04-14', '2026-04-15', '2026-04-16', '2026-10-15', '2026-12-29'], Holiday::query()->orderBy('date')->pluck('date')->map->toDateString()->all());
        $newYear = Holiday::query()->whereDate('date', '2026-04-15')->sole();
        $this->assertSame('Khmer New Year', $newYear->name);
        $this->assertSame('ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ', $newYear->local_name);
        $this->assertSame('nbc', $newYear->source);
        $this->assertStringContainsString('"Preah Borom Ratanakk Kaudh"', Holiday::query()->whereDate('date', '2026-10-15')->value('name'));
        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://nbc.gov.kh/en/news/public-holiday'));
    }

    public function test_a_year_the_national_bank_has_not_published_is_not_imported_yet(): void
    {
        ['admin' => $admin] = $this->company();
        $this->fakeNbc(2026, ['29 December' => ['Peace in Cambodia Day', 'ទិវាសន្តិភាពនៅកម្ពុជា']]);

        $this->actingAsTenantUser($admin)->postJson('/api/v1/holidays/import', ['year' => 2027])
            ->assertUnprocessable()->assertJsonPath('error', 'NOT_PUBLISHED');
        $this->assertSame(0, Holiday::query()->count());
    }

    public function test_upcoming_holidays_from_the_old_source_make_way_for_the_national_banks(): void
    {
        $this->company();
        $past = Holiday::query()->create(['date' => '2026-01-07', 'name' => 'Day of Victory over the Genocidal Regime', 'type' => 'public', 'source' => 'import']);
        Holiday::query()->create(['date' => '2026-12-10', 'name' => 'Not an official holiday', 'type' => 'public', 'source' => 'import']);
        Holiday::query()->create(['date' => '2026-12-29', 'name' => 'Peace Day', 'type' => 'public', 'source' => 'import', 'active' => false]);
        $own = Holiday::query()->create(['date' => '2026-12-31', 'name' => 'Company party', 'type' => 'company', 'source' => 'manual']);
        app(TenantSettings::class)->put(['holidays_auto_import' => true, 'holidays_imported_years' => [2026]]);
        $this->fakeNbc(2026, [
            '07 January' => ['Victory over Genocide Day', 'ទិវាជ័យជម្នះ'],
            '29 December' => ['Peace in Cambodia Day', 'ទិវាសន្តិភាពនៅកម្ពុជា'],
        ]);

        $this->at('2026-12-07 02:30');
        $this->artisan('holidays:import')->assertSuccessful();

        // Past days stay as they were (reports do not change); upcoming ones follow the bank.
        $this->assertSame('Day of Victory over the Genocidal Regime', $past->fresh()->name);
        $this->assertSame(0, Holiday::query()->whereDate('date', '2026-12-10')->count());
        $peace = Holiday::query()->whereDate('date', '2026-12-29')->sole();
        $this->assertSame(['Peace in Cambodia Day', 'nbc', false], [$peace->name, $peace->source, $peace->active]);   // still switched off
        $this->assertNotNull($own->fresh());

        // Done once: the next run leaves 2026 alone (2027 is not published yet).
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(3, Holiday::query()->count());
        $this->assertSame([2026], app(TenantSettings::class)->get('holidays_imported_years'));
    }

    public function test_public_holidays_are_added_every_year_without_anyone_asking(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        $listYear = 2026;
        Http::fake(function ($request) use (&$listYear) {
            $items = $listYear === 2026
                ? ['29 December' => 'Peace in Cambodia Day']
                : ['01 January' => "International New Year's Day", '07 January' => 'Victory over Genocide Day'];

            return Http::response($this->nbc($listYear, $items, khmer: str_contains($request->url(), '/km/')));
        });

        // October: only this year (missing so far); next year waits for November.
        $this->at('2026-10-15 02:30');
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(['2026-12-29'], Holiday::query()->pluck('date')->map->toDateString()->all());

        // November: the bank has not published next year yet; it is tried again daily.
        $this->at('2026-11-01 02:30');
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(1, Holiday::query()->count());

        $listYear = 2027;
        $this->at('2026-11-20 02:30');
        $this->artisan('holidays:import')->assertSuccessful();
        $sent = count(Http::recorded());
        $this->artisan('holidays:import')->assertSuccessful();   // nothing is downloaded twice
        $this->assertSame(3, Holiday::query()->count());
        $this->assertCount($sent, Http::recorded());
        $this->assertSame([2026, 2027], app(TenantSettings::class)->get('holidays_imported_years'));

        // The people who manage the calendar are asked to check the dates; staff are not.
        $this->assertSame(['holidays.imported', 'holidays.imported'], $admin->notifications()->pluck('data')->pluck('kind')->all());
        $this->assertSame(0, $staff->notifications()->count());

        // A company that turned it off is left alone.
        app(TenantSettings::class)->put(['holidays_auto_import' => false]);
        $this->artisan('holidays:import', ['--year' => 2028])->assertSuccessful();
        $this->assertCount($sent, Http::recorded());
    }

    public function test_a_failed_download_is_tried_again_the_next_day(): void
    {
        $this->company();
        $page = $this->nbc(2026, ['29 December' => 'Peace in Cambodia Day']);
        Http::fake(['nbc.gov.kh/*' => Http::sequence()->push('down', 503)->push('down', 503)->push('down', 503)->push($page)->push($page)]);
        $this->at('2026-10-15 02:30');

        $this->artisan('holidays:import')->assertFailed();
        $this->assertSame(0, Holiday::query()->count());
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(1, Holiday::query()->count());
    }

    public function test_other_countries_still_use_the_public_holiday_api(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->company();
        Http::fake(['date.nager.at/api/v3/PublicHolidays/2027/TH' => Http::response([['date' => '2027-04-13', 'name' => 'Songkran', 'localName' => 'สงกรานต์']])]);
        $this->actingAsTenantUser($admin)->postJson('/api/v1/holidays/import', ['year' => 2027, 'country_code' => 'TH'])->assertOk()->assertJsonPath('imported', 1);
        $this->assertSame('import', Holiday::query()->sole()->source);
    }
}
