<?php

namespace App\Console\Commands;

use App\Enums\Permission;
use App\Exceptions\HolidaysNotPublished;
use App\Models\Holiday;
use App\Models\Tenant;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Services\HolidayImporter;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Throwable;

#[Signature('holidays:import {--year= : Import this year instead of the usual ones}')]
#[Description('Add public holidays for companies that keep them up to date automatically: this year if missing, and next year from November')]
class ImportHolidays extends Command
{
    public function handle(TenantManager $tenancy): int
    {
        $failed = false;
        $tenancy->runForEach(function (Tenant $tenant) use (&$failed) {
            $settings = app(TenantSettings::class);
            if (! $settings->get('holidays_auto_import')) {
                return;
            }
            $now = now($settings->timezone());
            $years = $this->option('year') ? [(int) $this->option('year')] : array_filter([$now->year, $now->month >= 11 ? $now->year + 1 : null]);
            $done = array_map('intval', (array) $settings->get('holidays_imported_years'));
            if (strtoupper($tenant->country_code) === 'KH') {
                // Cambodia now follows the National Bank's list: years whose upcoming
                // holidays came from the old source are imported again.
                $old = Holiday::query()->where('source', HolidayImporter::OLD_SOURCE)->whereDate('date', '>=', $now->toDateString())
                    ->get()->map(fn (Holiday $h) => $h->date->year)->unique()->all();
                $done = array_values(array_diff($done, $old));
                $years = array_values(array_unique([...$years, ...array_filter($old, fn (int $y) => $y <= $now->year + 1)]));
            }
            foreach (array_diff($years, $done) as $year) {
                try {
                    $added = app(HolidayImporter::class)->import($tenant->country_code, $year);
                } catch (HolidaysNotPublished) {
                    // Tried again on the next run (daily) until the list is out.
                    $this->components->twoColumnDetail($tenant->code, "{$year}: not published yet");

                    continue;
                } catch (Throwable $e) {
                    // Tried again on the next run (daily).
                    $this->components->twoColumnDetail($tenant->code, "{$year}: <fg=red>could not download</>");
                    $failed = true;

                    continue;
                }
                $settings->put(['holidays_imported_years' => array_values(array_unique([...$done, $year]))]);
                $done[] = $year;
                $this->components->twoColumnDetail($tenant->code, "{$year}: {$added} added");
                if ($added > 0) {
                    // Lunar holidays move; ask the people who manage the calendar to check the dates.
                    User::query()->active()->get()->filter(fn (User $u) => $u->hasPermission(Permission::SettingsManage))
                        ->each->notify(new AppNotification('holidays.imported', ':year public holidays added', ':count public holidays for :year were added to the calendar. Check the dates and switch off any your company works on.', ['screen' => 'holidays', 'year' => $year], push: false, replace: ['year' => $year, 'count' => $added]));
                }
            }
        });

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
