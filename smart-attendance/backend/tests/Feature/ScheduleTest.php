<?php

namespace Tests\Feature;

use App\Enums\RequestStatus;
use App\Models\AttendanceCorrection;
use App\Models\AttendancePunch;
use App\Models\Shift;
use App\Models\Timetable;
use App\Models\User;
use Carbon\CarbonImmutable;
use Tests\TestCase;

class ScheduleTest extends TestCase
{
    private function punch(User $user, string $date, string $time, int $timetableId, string $type): void
    {
        AttendancePunch::query()->create([
            'user_id' => $user->id, 'work_date' => $date, 'timetable_id' => $timetableId, 'type' => $type,
            'punched_at' => CarbonImmutable::parse("{$date} {$time}", 'Asia/Phnom_Penh'), 'status' => 'normal', 'offset_minutes' => 0,
            'mode' => 'office', 'source' => 'app', 'verified_by' => 'gps',
        ]);
    }

    /**
     * @return list<string>
     */
    private function statuses(User $admin, User $staff, string $from, string $to): array
    {
        return array_column($this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from={$from}&to={$to}&user_id={$staff->id}")->assertOk()->json('data.0.days'), 'status');
    }

    public function test_changing_a_shifts_sessions_from_a_date_keeps_earlier_days_as_they_were(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $morning = Timetable::query()->where('name', 'Morning')->value('id');
        foreach (['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'] as $d) {
            $this->punch($staff, $d, '08:00', $morning, 'in');
            $this->punch($staff, $d, '12:00', $morning, 'out');
        }
        $this->at('2026-12-08 18:00');
        $shift = Shift::query()->where('is_default', true)->sole();

        // From Wednesday the company works mornings only.
        $this->actingAsTenantUser($admin)->patchJson("/api/v1/shifts/{$shift->id}", ['timetable_ids' => [$morning], 'effective_from' => '2026-12-09', 'change_reason' => 'Half days in December'])
            ->assertOk()->assertJsonPath('data.versions.1.effective_from', '2026-12-09')->assertJsonPath('data.versions.1.upcoming', true);

        $this->at('2026-12-10 18:00');
        // Monday and Tuesday still expected the afternoon too; Wednesday on, mornings are a full day.
        $this->assertSame(['incomplete', 'incomplete', 'present', 'present'], $this->statuses($admin, $staff, '2026-12-07', '2026-12-10'));
    }

    public function test_a_units_default_shift_changes_on_a_date(): void
    {
        ['staff' => $staff, 'admin' => $admin, 'department' => $department] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $morning = Timetable::query()->where('name', 'Morning')->value('id');
        $api = $this->actingAsTenantUser($admin);
        $mornings = $api->postJson('/api/v1/shifts', ['name' => 'Mornings', 'timetable_ids' => [$morning]])->assertCreated()->json('data.id');
        foreach (['2026-12-08', '2026-12-09'] as $d) {
            $this->punch($staff, $d, '08:00', $morning, 'in');
            $this->punch($staff, $d, '12:00', $morning, 'out');
        }
        $this->at('2026-12-09 18:00');

        $api->patchJson("/api/v1/departments/{$department->id}", ['default_shift_id' => $mornings, 'effective_from' => '2026-12-09'])->assertOk();

        $this->assertSame(['incomplete', 'present'], $this->statuses($admin, $staff, '2026-12-08', '2026-12-09'));
    }

    public function test_a_weekday_pattern_makes_saturday_a_half_day(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $morning = Timetable::query()->where('name', 'Morning')->value('id');
        $afternoon = Timetable::query()->where('name', 'Afternoon')->value('id');
        $full = [$morning, $afternoon];
        $api = $this->actingAsTenantUser($admin);
        $sixDays = $api->postJson('/api/v1/shifts', [
            'name' => 'Six days', 'timetable_ids' => $full,
            'weekdays' => ['1' => $full, '2' => $full, '3' => $full, '4' => $full, '5' => $full, '6' => [$morning]],
        ])->assertCreated()->json('data.id');
        $api->postJson('/api/v1/shifts', ['name' => 'Bad', 'timetable_ids' => [$morning], 'weekdays' => ['6' => [$afternoon]]])
            ->assertUnprocessable()->assertJsonValidationErrors('weekdays');
        $staff->update(['shift_id' => $sixDays]);
        $this->punch($staff, '2026-12-12', '08:00', $morning, 'in');
        $this->punch($staff, '2026-12-12', '12:00', $morning, 'out');
        $this->at('2026-12-14 07:00');

        // Saturday morning is a full working day for this shift; Sunday is its rest day.
        $this->assertSame(['present', 'weekend'], $this->statuses($admin, $staff, '2026-12-12', '2026-12-13'));
        $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/monthly?month=2026-12&user_id={$staff->id}")
            ->assertJsonPath('data.0.scheduled_days', 27);   // 31 days − 4 Sundays
    }

    public function test_the_company_work_week_can_make_saturday_a_morning(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $api = $this->actingAsTenantUser($admin);

        // Saturday: morning only; Sunday: weekend. A weekend day cannot also be a morning.
        $api->putJson('/api/v1/settings', ['weekend_days' => [0], 'half_days' => [6, 0]])->assertOk()
            ->assertJsonPath('data.weekend_days', [0])->assertJsonPath('data.half_days', [6]);
        $me = fn () => $this->actingAsTenantUser($staff);

        $this->at('2026-12-12 07:30');   // a Saturday
        $sessions = $me()->getJson('/api/v1/attendance/today')->assertOk()->json('data.sessions');
        $this->assertSame(['Morning'], array_column($sessions, 'name'));
        $this->at('2026-12-11 07:30');   // Friday: the whole day
        $this->assertSame(['Morning', 'Afternoon'], array_column($me()->getJson('/api/v1/attendance/today')->json('data.sessions'), 'name'));

        $this->punch($staff, '2026-12-12', '08:00', Timetable::query()->where('name', 'Morning')->value('id'), 'in');
        $this->punch($staff, '2026-12-12', '12:00', Timetable::query()->where('name', 'Morning')->value('id'), 'out');
        $this->at('2026-12-14 07:00');
        $this->assertSame(['present', 'weekend'], $this->statuses($admin, $staff, '2026-12-12', '2026-12-13'));
    }

    public function test_a_day_can_be_the_afternoon_only(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $api = $this->actingAsTenantUser($admin);

        // Saturday: afternoon only. A day is never both a morning and an afternoon: the morning wins.
        $api->putJson('/api/v1/settings', ['weekend_days' => [0], 'half_days' => [5], 'afternoon_days' => [6, 5, 0]])->assertOk()
            ->assertJsonPath('data.half_days', [5])->assertJsonPath('data.afternoon_days', [6]);
        $me = fn () => $this->actingAsTenantUser($staff);

        $this->at('2026-12-12 07:30');   // a Saturday
        $this->assertSame(['Afternoon'], array_column($me()->getJson('/api/v1/attendance/today')->assertOk()->json('data.sessions'), 'name'));
        $this->at('2026-12-11 07:30');   // Friday: the morning
        $this->assertSame(['Morning'], array_column($me()->getJson('/api/v1/attendance/today')->json('data.sessions'), 'name'));
        $this->at('2026-12-10 07:30');   // Thursday: the whole day
        $this->assertSame(['Morning', 'Afternoon'], array_column($me()->getJson('/api/v1/attendance/today')->json('data.sessions'), 'name'));
    }

    public function test_an_overnight_session_belongs_to_the_day_it_starts(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $api = $this->actingAsTenantUser($admin);
        $night = $api->postJson('/api/v1/timetables', ['name' => 'Night', 'start_time' => '22:00', 'end_time' => '06:00', 'checkout_closes_after' => 180])->assertCreated()->json('data.id');
        $nights = $api->postJson('/api/v1/shifts', ['name' => 'Nights', 'timetable_ids' => [$night]])->assertCreated()->json('data.id');
        $staff->update(['shift_id' => $nights]);
        $me = fn () => $this->actingAsTenantUser($staff);

        $this->at('2026-12-07 21:30');
        $me()->getJson('/api/v1/attendance/today')->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.sessions.0.overnight', true);
        $me()->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office'])->assertCreated()->assertJsonPath('punch.status', 'normal')->assertJsonPath('today.date', '2026-12-07');

        // After midnight the open session is still Monday's.
        $this->at('2026-12-08 02:00');
        $me()->getJson('/api/v1/attendance/today')->assertJsonPath('data.date', '2026-12-07')->assertJsonPath('data.next.type', 'out')->assertJsonPath('data.worked_minutes', 270);
        $this->at('2026-12-08 06:05');
        $me()->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office'])->assertCreated()
            ->assertJsonPath('punch.type', 'out')->assertJsonPath('punch.status', 'normal');
        $this->assertSame(['2026-12-07', '2026-12-07'], AttendancePunch::query()->orderBy('id')->get()->map(fn ($p) => $p->work_date->toDateString())->all());

        // Tuesday evening is Tuesday's own session again.
        $this->at('2026-12-08 21:15');
        $me()->getJson('/api/v1/attendance/today')->assertJsonPath('data.date', '2026-12-08')->assertJsonPath('data.next.type', 'in');
        $day = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from=2026-12-07&to=2026-12-07&user_id={$staff->id}")->json('data.0.days.0');
        $this->assertSame('present', $day['status']);
        $this->assertSame(515, $day['worked_minutes']);   // 21:30 to 06:05
    }

    public function test_a_missed_overnight_check_out_lands_on_the_next_morning(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $night = Timetable::query()->create(['name' => 'Night', 'start_time' => '22:00', 'end_time' => '06:00']);
        $correction = AttendanceCorrection::query()->create([
            'user_id' => $staff->id, 'work_date' => '2026-12-07', 'timetable_id' => $night->id, 'punch_type' => 'out',
            'requested_time' => '06:00', 'reason' => 'Phone died', 'status' => RequestStatus::Pending, 'approver_id' => $supervisor->id,
        ]);
        $this->at('2026-12-08 09:00');

        $this->actingAsTenantUser($supervisor)->postJson("/api/v1/corrections/{$correction->id}/approve")->assertOk();

        $punch = AttendancePunch::query()->sole();
        $this->assertSame('2026-12-08 06:00', $punch->punched_at->setTimezone('Asia/Phnom_Penh')->format('Y-m-d H:i'));
        $this->assertSame('normal', $punch->status);
    }

    public function test_an_unpaid_break_is_taken_off_a_full_session(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $api = $this->actingAsTenantUser($admin);
        $day = $api->postJson('/api/v1/timetables', ['name' => 'Day', 'start_time' => '08:00', 'end_time' => '17:00', 'break_minutes' => 60])->assertCreated()->json('data.id');
        $api->patchJson('/api/v1/shifts/'.Shift::query()->where('is_default', true)->value('id'), ['timetable_ids' => [$day], 'effective_from' => '2026-12-01'])->assertOk();
        $this->punch($staff, '2026-12-07', '08:00', $day, 'in');
        $this->punch($staff, '2026-12-07', '17:00', $day, 'out');
        $this->punch($staff, '2026-12-08', '08:00', $day, 'in');
        $this->punch($staff, '2026-12-08', '11:00', $day, 'out');   // left before the middle: no break taken
        $this->at('2026-12-09 07:00');

        $days = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from=2026-12-07&to=2026-12-08&user_id={$staff->id}")->json('data.0.days');
        $this->assertSame([480, 180], array_column($days, 'worked_minutes'));
    }
}
