<?php

namespace Tests\Feature;

use App\Models\Holiday;
use App\Services\TenantSettings;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class HolidayTest extends TestCase
{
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
        Http::fake(['date.nager.at/*' => Http::response([
            ['date' => '2027-01-01', 'name' => "New Year's Day", 'localName' => 'ទិវាចូលឆ្នាំសកល'],
            ['date' => '2027-01-07', 'name' => 'Victory over Genocide Day', 'localName' => 'ទិវាជ័យជម្នះ'],
            ['date' => '2027-05-01', 'name' => 'International Labour Day', 'localName' => 'ទិវាពលកម្មអន្តរជាតិ'],
        ])]);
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

    public function test_public_holidays_are_added_every_year_without_anyone_asking(): void
    {
        ['admin' => $admin, 'staff' => $staff] = $this->company();
        Http::fake([
            'date.nager.at/api/v3/PublicHolidays/2026/KH' => Http::response([['date' => '2026-12-29', 'name' => 'Test Day', 'localName' => 'ថ្ងៃសាកល្បង']]),
            'date.nager.at/api/v3/PublicHolidays/2027/KH' => Http::response([
                ['date' => '2027-01-01', 'name' => "New Year's Day", 'localName' => 'ទិវាចូលឆ្នាំសកល'],
                ['date' => '2027-01-07', 'name' => 'Victory over Genocide Day', 'localName' => 'ទិវាជ័យជម្នះ'],
            ]),
        ]);

        // October: only this year (missing so far); next year waits for November.
        $this->at('2026-10-15 02:30');
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(['2026-12-29'], Holiday::query()->pluck('date')->map->toDateString()->all());

        $this->at('2026-11-01 02:30');
        $this->artisan('holidays:import')->assertSuccessful();
        $this->artisan('holidays:import')->assertSuccessful();   // nothing is downloaded twice
        $this->assertSame(3, Holiday::query()->count());
        Http::assertSentCount(2);
        $this->assertSame([2026, 2027], app(TenantSettings::class)->get('holidays_imported_years'));

        // The people who manage the calendar are asked to check the dates; staff are not.
        $this->assertSame(['holidays.imported', 'holidays.imported'], $admin->notifications()->pluck('data')->pluck('kind')->all());
        $this->assertSame(0, $staff->notifications()->count());

        // A company that turned it off is left alone.
        app(TenantSettings::class)->put(['holidays_auto_import' => false]);
        $this->artisan('holidays:import', ['--year' => 2028])->assertSuccessful();
        Http::assertSentCount(2);
    }

    public function test_a_failed_download_is_tried_again_the_next_day(): void
    {
        $this->company();
        Http::fake(['date.nager.at/*' => Http::sequence()->push('down', 503)->push('down', 503)->push('down', 503)
            ->push([['date' => '2026-12-29', 'name' => 'Test Day']])]);
        $this->at('2026-10-15 02:30');

        $this->artisan('holidays:import')->assertFailed();
        $this->assertSame(0, Holiday::query()->count());
        $this->artisan('holidays:import')->assertSuccessful();
        $this->assertSame(1, Holiday::query()->count());
    }
}
