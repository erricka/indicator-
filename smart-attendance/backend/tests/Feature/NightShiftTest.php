<?php

namespace Tests\Feature;

use App\Models\AttendancePunch;
use App\Models\Holiday;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * A 19:00–05:00 night shift worked Monday to Saturday, set up the way an HR
 * admin does it in the web app, then clocked through the API the phone app uses.
 */
class NightShiftTest extends TestCase
{
    /**
     * @return array{staff: User, admin: User, night: int, shift: int}
     */
    private function nightShift(): array
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-11-01']);
        $api = $this->actingAsTenantUser($admin);
        $night = $api->postJson('/api/v1/timetables', ['name' => 'Night Shift', 'start_time' => '19:00', 'end_time' => '05:00'])->assertCreated()->json('data.id');
        $week = array_fill_keys(['1', '2', '3', '4', '5', '6'], [$night]);
        $shift = $api->postJson('/api/v1/shifts', ['name' => 'Night Shift', 'timetable_ids' => [$night], 'weekdays' => $week])->assertCreated()->json('data.id');
        $api->patchJson("/api/v1/employees/{$staff->id}", ['shift_id' => $shift])->assertOk();

        return ['staff' => $staff->fresh(), 'admin' => $admin, 'night' => $night, 'shift' => $shift];
    }

    private function today(User $user): TestResponse
    {
        return $this->actingAsTenantUser($user)->getJson('/api/v1/attendance/today')->assertOk();
    }

    private function clock(User $user): TestResponse
    {
        return $this->actingAsTenantUser($user)->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office', 'note' => 'Traffic']);
    }

    public function test_a_full_week_of_night_shifts_clocks_in_and_out_across_midnight(): void
    {
        ['staff' => $staff, 'night' => $night] = $this->nightShift();

        // Monday afternoon: tonight's session is shown, clock-in opens at 18:00.
        $this->at('2026-12-07 15:00');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-07')->assertJsonPath('data.shift.name', 'Night Shift')
            ->assertJsonPath('data.sessions.0.overnight', true)->assertJsonPath('data.sessions.0.start', '19:00')->assertJsonPath('data.sessions.0.end', '05:00')
            ->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.open', false)
            ->assertJsonPath('data.next.opens_at', '2026-12-07T18:00:00+07:00')->assertJsonPath('data.next.closes_at', '2026-12-08T09:00:00+07:00');
        $this->clock($staff)->assertStatus(409)->assertJsonPath('error', 'NOT_OPEN_YET');

        // 18:55: on time.
        $this->at('2026-12-07 18:55');
        $this->today($staff)->assertJsonPath('data.next.open', true);
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'in')->assertJsonPath('punch.status', 'normal')->assertJsonPath('today.date', '2026-12-07');

        // Just after midnight the phone still shows Monday's shift with Clock Out.
        $this->at('2026-12-08 00:30');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-07')->assertJsonPath('data.next.type', 'out')->assertJsonPath('data.next.open', true)
            ->assertJsonPath('data.next.closes_at', '2026-12-08T09:00:00+07:00')->assertJsonPath('data.worked_minutes', 335);

        // 05:03 Tuesday: clock out lands on Monday's record.
        $this->at('2026-12-08 05:03');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'out')->assertJsonPath('punch.status', 'normal');
        $this->assertSame(['2026-12-07', '2026-12-07'], AttendancePunch::query()->orderBy('id')->get()->map(fn ($p) => $p->work_date->toDateString())->all());

        // Tuesday morning: Monday is done, Tuesday night not open yet.
        $this->at('2026-12-08 07:00');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-08')->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.open', false);

        // Tuesday: 25 minutes late in, 30 minutes early out.
        $this->at('2026-12-08 19:25');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.status', 'late')->assertJsonPath('punch.offset_minutes', 25);
        $this->at('2026-12-09 04:30');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'out')->assertJsonPath('punch.status', 'early')->assertJsonPath('punch.offset_minutes', -30);

        // Wednesday: clock in after midnight (still Wednesday's session), clock out late in the window.
        $this->at('2026-12-10 01:00');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-09')->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.open', true);
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.status', 'late')->assertJsonPath('today.date', '2026-12-09');
        $this->at('2026-12-10 08:59');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'out');

        // Thursday: a checkout after the overnight cutoff needs a reason and belongs to Thursday.
        $this->at('2026-12-10 19:00');
        $this->clock($staff)->assertCreated()->assertJsonPath('today.date', '2026-12-10');
        $this->at('2026-12-11 09:01');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-10')->assertJsonPath('data.next.type', 'out')->assertJsonPath('data.next.requires_reason', true);
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office'])
            ->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');
        $this->actingAsTenantUser($staff)->postJson('/api/v1/attendance/punch', $this->gps() + ['note' => 'Forgot to check out'])
            ->assertCreated()->assertJsonPath('punch.status', 'late');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-11')->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.open', false);

        // Saturday night runs into Sunday, the shift's rest day.
        $this->at('2026-12-12 18:58');
        $this->clock($staff)->assertCreated()->assertJsonPath('today.date', '2026-12-12');
        $this->at('2026-12-13 05:01');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-12')->assertJsonPath('data.next.type', 'out');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'out');

        // Sunday evening: no session; extra work could still be recorded as rest-day work.
        $this->at('2026-12-13 19:30');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-13')->assertJsonPath('data.working', false)->assertJsonPath('data.sessions', [])
            ->assertJsonPath('data.next.timetable_id', null);

        // Every punch carries the night session and the day the shift started.
        $this->assertSame(
            [['2026-12-07', 'in'], ['2026-12-07', 'out'], ['2026-12-08', 'in'], ['2026-12-08', 'out'], ['2026-12-09', 'in'], ['2026-12-09', 'out'], ['2026-12-10', 'in'], ['2026-12-10', 'out'], ['2026-12-12', 'in'], ['2026-12-12', 'out']],
            AttendancePunch::query()->orderBy('punched_at')->get()->map(fn ($p) => [$p->work_date->toDateString(), $p->type->value])->all(),
        );
        $this->assertSame([$night], AttendancePunch::query()->distinct()->pluck('timetable_id')->all());
    }

    public function test_night_shift_reports_and_hr_sheet(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->nightShift();
        $staff->update(['hire_date' => '2026-12-07']);
        foreach ([['2026-12-07 18:55', '2026-12-08 05:03'], ['2026-12-08 19:25', '2026-12-09 04:30']] as [$in, $out]) {
            $this->at($in);
            $this->clock($staff)->assertCreated();
            $this->at($out);
            $this->clock($staff)->assertCreated();
        }
        $this->at('2026-12-09 19:05');
        $this->clock($staff)->assertCreated();   // Wednesday: forgot to clock out
        $this->at('2026-12-10 12:00');

        $days = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from=2026-12-07&to=2026-12-09&user_id={$staff->id}")->json('data.0.days');
        $this->assertSame(['present', 'late', 'incomplete'], array_column($days, 'status'));   // late wins over early, as on day shifts
        $this->assertSame([608, 545], [$days[0]['worked_minutes'], $days[1]['worked_minutes']]);   // 18:55–05:03 and 19:25–04:30
        $this->assertSame([1, 1], [$days[1]['late_count'], $days[1]['early_count']]);

        $sheet = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/sheets?month=2026-12&user_id={$staff->id}")->json('data.0');
        $rows = collect($sheet['rows'])->keyBy('date');
        $this->assertSame(['Night Shift', '18:55', '05:03', 'N', 'N'], array_values(array_intersect_key($rows['2026-12-07'], array_flip(['session', 'in', 'out', 'late', 'early']))));
        $this->assertSame(['L', 'E'], [$rows['2026-12-08']['late'], $rows['2026-12-08']['early']]);
        $this->assertSame(['N', 'F'], [$rows['2026-12-09']['late'], $rows['2026-12-09']['early']]);
        $this->assertSame(['L' => 1, 'LP' => 0, 'E' => 1, 'EP' => 0, 'F' => 1, 'FP' => 0], $sheet['tally']);
        $this->assertSame(3, $sheet['working_days']);
    }

    public function test_a_public_holiday_night_has_no_session_to_clock(): void
    {
        ['staff' => $staff] = $this->nightShift();
        Holiday::query()->create(['date' => '2026-12-10', 'name' => 'Human Rights Day']);

        $this->at('2026-12-10 19:00');
        $this->today($staff)->assertJsonPath('data.working', false)->assertJsonPath('data.holiday', 'Human Rights Day');

        // The night before the holiday still closes normally the next morning.
        $this->at('2026-12-09 19:00');
        $this->clock($staff)->assertCreated();
        $this->at('2026-12-10 05:00');
        $this->today($staff)->assertJsonPath('data.date', '2026-12-09')->assertJsonPath('data.next.type', 'out');
        $this->clock($staff)->assertCreated()->assertJsonPath('punch.type', 'out');
        $this->assertSame(['2026-12-09', '2026-12-09'], AttendancePunch::query()->orderBy('id')->get()->map(fn ($p) => $p->work_date->toDateString())->all());
    }

    public function test_someone_without_the_night_shift_can_check_in_late_for_the_day_shift(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->nightShift();
        $other = User::factory()->create(['employee_code' => 'KH-001', 'name' => 'Sovan', 'department_id' => $staff->department_id, 'hire_date' => '2026-11-01']);

        // The department's day shift offers an afternoon check-in through its cutoff.
        $this->at('2026-12-07 19:05');
        $this->today($other)->assertJsonPath('data.shift.name', 'Standard 08:00–17:00')
            ->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.label', 'Clock In · Afternoon')->assertJsonPath('data.next.requires_reason', true);
        $this->at('2026-12-07 21:05');
        $this->today($other)->assertJsonPath('data.next.requires_reason', true);
        $this->actingAsTenantUser($other)->postJson('/api/v1/attendance/punch', $this->gps(20, 10) + ['mode' => 'office'])
            ->assertUnprocessable()->assertJsonPath('error', 'LATE_REASON_REQUIRED');

        // Once HR gives them the night shift the same evening, clock-in opens straight away.
        $shift = $this->actingAsTenantUser($admin)->getJson('/api/v1/shifts')->collect('data')->firstWhere('name', 'Night Shift')['id'];
        $this->actingAsTenantUser($admin)->patchJson("/api/v1/employees/{$other->id}", ['shift_id' => $shift])->assertOk();
        $this->today($other)->assertJsonPath('data.shift.name', 'Night Shift')->assertJsonPath('data.next.type', 'in')->assertJsonPath('data.next.open', true);
        $this->clock($other)->assertCreated()->assertJsonPath('punch.status', 'late')->assertJsonPath('punch.offset_minutes', 125);
    }
}
