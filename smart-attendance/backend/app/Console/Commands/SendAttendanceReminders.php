<?php

namespace App\Console\Commands;

use App\Enums\PunchType;
use App\Enums\RequestStatus;
use App\Models\AttendancePunch;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Notifications\AppNotification;
use App\Services\TenantSettings;
use App\Services\WorkCalendar;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;

#[Signature('attendance:remind')]
#[Description('Push "you have not clocked in / out yet" reminders for each session')]
class SendAttendanceReminders extends Command
{
    /** Minutes after a session starts (clock-in) or ends (clock-out) before reminding. */
    private const AFTER_MINUTES = 5;

    public function handle(TenantManager $tenancy): int
    {
        $tenancy->runForEach(function () {
            $settings = app(TenantSettings::class);
            $calendar = app(WorkCalendar::class);
            $calendar->forget();
            $now = CarbonImmutable::now($settings->timezone());
            $today = $now->toDateString();
            $onLeave = LeaveRequest::query()->where('status', RequestStatus::Approved)->where('part', 'full')
                ->whereDate('start_date', '<=', $today)->whereDate('end_date', '>=', $today)->pluck('user_id')->all();

            User::query()->active()->whereHas('deviceTokens')->whereNotIn('id', $onLeave)->with('department')->each(function (User $user) use ($calendar, $now) {
                // Yesterday too, for the check-out of an overnight session ending this morning.
                foreach ([$now->subDay(), $now] as $when) {
                    $this->remind($user, $calendar->day($user, $when), $now);
                }
            });
        });

        return self::SUCCESS;
    }

    /**
     * @param  array{date: string, working: bool, shift: mixed}  $day
     */
    private function remind(User $user, array $day, CarbonImmutable $now): void
    {
        $date = $day['date'];
        if (! $day['working']) {
            return;
        }
        foreach ($day['shift']->timetables as $t) {
            $start = $t->startOn($date, $now->getTimezone()->getName());
            $end = $t->endOn($date, $now->getTimezone()->getName());
            $checks = [[PunchType::In, $start, 'Time to clock in for :session'], [PunchType::Out, $end, "Don't forget to clock out (:session)"]];
            foreach ($checks as [$type, $at, $title]) {
                if ($type === PunchType::Out && ! $t->require_checkout) {
                    continue;
                }
                $due = $at->addMinutes(self::AFTER_MINUTES);
                if ($now->lessThan($due) || $now->greaterThan($due->addMinutes(30))) {
                    continue;
                }
                $done = AttendancePunch::query()->where('user_id', $user->id)->whereDate('work_date', $date)
                    ->where('timetable_id', $t->id)->where('type', $type)->exists();
                $key = "remind:{$user->id}:{$date}:{$t->id}:{$type->value}";
                if ($done || ! Cache::add($key, true, now()->addHours(12))) {
                    continue;
                }
                $user->notify(new AppNotification('reminder', $title, 'Open the app and tap the button.', ['screen' => 'home'], push: true, replace: ['session' => fn () => __($t->name)]));
            }
        }
    }
}
