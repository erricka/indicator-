<?php

namespace Tests\Feature;

use App\Enums\RequestStatus;
use App\Models\AttendancePunch;
use App\Models\Department;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Shift;
use App\Models\Timetable;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class ReportAndStructureTest extends TestCase
{
    /**
     * A week in December 2026 for Sokha: Tue present, Wed late, Thu on leave,
     * Fri public holiday, the weekend, Mon absent, Tue rostered off, Wed today.
     *
     * @return array<string, mixed>
     */
    private function week(): array
    {
        $company = $this->company();
        ['staff' => $staff, 'supervisor' => $supervisor] = $company;
        $this->workDay($staff, '2026-12-01');
        $this->workDay($staff, '2026-12-02', lateMinutes: 25);
        LeaveRequest::query()->create([
            'user_id' => $staff->id, 'leave_type_id' => LeaveType::query()->where('code', 'annual')->value('id'),
            'start_date' => '2026-12-03', 'end_date' => '2026-12-03', 'part' => 'full', 'days' => 1, 'reason' => 'Rest', 'status' => RequestStatus::Approved,
        ]);
        Holiday::query()->create(['date' => '2026-12-04', 'name' => 'Company Day']);
        $this->at('2026-12-07 12:00');
        $this->actingAsTenantUser($supervisor)->postJson('/api/v1/roster', ['user_id' => $staff->id, 'start_date' => '2026-12-08', 'end_date' => '2026-12-08', 'kind' => 'day_off', 'note' => 'Swap'])->assertCreated();
        $this->at('2026-12-09 07:00');

        return $company;
    }

    private function workDay(User $user, string $date, int $lateMinutes = 0): void
    {
        $times = ['Morning' => ['08:00', '12:00'], 'Afternoon' => ['13:00', '17:00']];
        foreach (Timetable::query()->get() as $t) {
            [$in, $out] = $times[$t->name];
            $late = $t->name === 'Morning' ? $lateMinutes : 0;
            foreach (['in' => CarbonImmutable::parse("{$date} {$in}", 'Asia/Phnom_Penh')->addMinutes($late), 'out' => CarbonImmutable::parse("{$date} {$out}", 'Asia/Phnom_Penh')] as $type => $at) {
                AttendancePunch::query()->create([
                    'user_id' => $user->id, 'work_date' => $date, 'timetable_id' => $t->id, 'type' => $type, 'punched_at' => $at,
                    'status' => $type === 'in' && $late > 0 ? 'late' : 'normal', 'offset_minutes' => $type === 'in' ? $late : 0,
                    'mode' => 'office', 'source' => 'app', 'verified_by' => 'gps',
                ]);
            }
        }
    }

    public function test_weekends_holidays_leave_and_days_off_are_not_counted_as_absent(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->week();

        $days = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from=2026-12-01&to=2026-12-09&user_id={$staff->id}")
            ->assertOk()->json('data.0.days');
        $this->assertSame(
            ['present', 'late', 'leave', 'holiday', 'weekend', 'weekend', 'absent', 'day_off', 'not_yet'],
            array_column($days, 'status'),
        );
        $this->assertSame('08:25', $days[1]['punches'][0]['time']);
        $this->assertSame(480, $days[0]['worked_minutes']);
    }

    public function test_the_hr_sheet_lists_each_session_with_late_early_forgot_codes_and_a_score(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->week();
        // Mon 7th: no clock-out in the morning (forgot), afternoon clock-out sent later as a missed-attendance request.
        $morning = Timetable::query()->where('name', 'Morning')->firstOrFail();
        $afternoon = Timetable::query()->where('name', 'Afternoon')->firstOrFail();
        $punch = fn (Timetable $t, string $type, string $time, string $source = 'app', ?string $note = null) => AttendancePunch::query()->create([
            'user_id' => $staff->id, 'work_date' => '2026-12-07', 'timetable_id' => $t->id, 'type' => $type,
            'punched_at' => CarbonImmutable::parse("2026-12-07 {$time}", 'Asia/Phnom_Penh'), 'status' => 'normal', 'offset_minutes' => 0,
            'mode' => 'office', 'source' => $source, 'verified_by' => 'gps', 'note' => $note,
        ]);
        $punch($morning, 'in', '07:55');
        $punch($afternoon, 'in', '12:58');
        $punch($afternoon, 'out', '17:00', 'correction', 'Visited a client site');

        $sheet = $this->actingAsTenantUser($admin)->getJson("/api/v1/reports/sheets?month=2026-12&user_id={$staff->id}")
            ->assertOk()->json('data.0');

        $rows = collect($sheet['rows'])->groupBy('date');
        $this->assertSame(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-09'], $rows->keys()->all());
        $this->assertSame([null, null], [$rows['2026-12-09'][0]['late'], $rows['2026-12-09'][0]['early']]);
        $this->assertSame(['Morning', 'Afternoon'], $rows['2026-12-01']->pluck('session')->all());
        $this->assertSame([['08:00', '12:00', 'N', 'N']], $rows['2026-12-01']->take(1)->map(fn ($r) => [$r['in'], $r['out'], $r['late'], $r['early']])->values()->all());
        $this->assertSame('L', $rows['2026-12-02'][0]['late']);
        $this->assertSame(['LV', 'LV'], [$rows['2026-12-03'][0]['late'], $rows['2026-12-03'][1]['early']]);
        $this->assertSame(['H', 'Company Day'], [$rows['2026-12-04'][0]['late'], $rows['2026-12-04'][0]['reason']]);
        $this->assertSame(['N', 'F'], [$rows['2026-12-07'][0]['late'], $rows['2026-12-07'][0]['early']]);
        $this->assertSame(['N', 'FP', 'Visited a client site'], [$rows['2026-12-07'][1]['late'], $rows['2026-12-07'][1]['early'], $rows['2026-12-07'][1]['reason']]);

        $this->assertSame(['L' => 1, 'LP' => 0, 'E' => 0, 'EP' => 0, 'F' => 1, 'FP' => 1], $sheet['tally']);
        // Finished working days: 1st, 2nd and 7th (3rd on leave, 8th rostered off, 9th still under way).
        $this->assertSame(3, $sheet['working_days']);
        $this->assertSame(12, $sheet['expected_punches']);
        $this->assertSame(round(1 - 2 / 12, 3), $sheet['score']);
        $this->assertEquals([['days' => 1, 'code' => 'annual', 'name' => 'Annual leave']], $sheet['leave_by_type']);

        // Staff see only their own sheet; supervisors their department.
        $this->actingAsTenantUser($staff)->getJson("/api/v1/reports/sheets?month=2026-12&user_id={$supervisor->id}")->assertNotFound();
        $this->assertCount(2, $this->actingAsTenantUser($supervisor)->getJson('/api/v1/reports/sheets?month=2026-12')->json('data'));
    }

    public function test_monthly_summary_counts_only_working_days(): void
    {
        ['staff' => $staff] = $this->week();

        $this->actingAsTenantUser($staff)->getJson('/api/v1/reports/monthly?month=2026-12')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.scheduled_days', 21)       // 23 weekdays − 1 holiday − 1 rostered day off
            ->assertJsonPath('data.0.working_days_to_date', 5)
            ->assertJsonPath('data.0.present_days', 2)
            ->assertJsonPath('data.0.absent_days', 1)
            ->assertJsonPath('data.0.late_count', 1)
            ->assertJsonPath('data.0.late_minutes', 25)
            ->assertJsonPath('data.0.leave_days', 1)
            ->assertJsonPath('data.0.holidays', 1)
            ->assertJsonPath('data.0.attendance_rate', 0.5);
    }

    public function test_nobody_is_absent_before_their_first_day(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();
        $staff->update(['hire_date' => '2026-12-07']);
        $this->at('2026-12-09 12:00');

        $this->actingAsTenantUser($staff)->getJson('/api/v1/reports/monthly?month=2026-12')
            ->assertJsonPath('data.0.scheduled_days', 19)       // 23 weekdays, from Monday 7 December only
            ->assertJsonPath('data.0.absent_days', 3);          // 7, 8, 9 December, not the week before
        $days = collect($this->actingAsTenantUser($staff)->getJson('/api/v1/reports/grid?from=2026-12-03&to=2026-12-07')->json('data.0.days'))->pluck('status', 'date');
        $this->assertSame('not_started', $days['2026-12-04']);
        $this->assertSame('absent', $days['2026-12-07']);

        // Someone without a hire date starts the day their account was created.
        $this->at('2026-12-09 08:00');
        $new = $this->actingAsTenantUser($admin)->postJson('/api/v1/employees', ['employee_code' => 'KH-0500', 'phone' => '012 000 103', 'name' => 'New Starter'])->assertCreated()->json('data.id');
        $grid = collect($this->actingAsTenantUser($admin)->getJson("/api/v1/reports/grid?from=2026-12-07&to=2026-12-09&user_id={$new}")->json('data.0.days'))->pluck('status', 'date');
        $this->assertSame(['2026-12-07' => 'not_started', '2026-12-08' => 'not_started', '2026-12-09' => 'not_yet'], $grid->all());
    }

    public function test_the_daily_report_lists_late_absent_and_leave_days_with_filters(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->week();
        $api = $this->actingAsTenantUser($admin);
        $url = fn (string $query) => "/api/v1/reports/daily?from=2026-12-01&to=2026-12-09&user_id={$staff->id}&{$query}";
        $q = fn (string $query) => $api->getJson($url($query))->assertOk();

        $late = $q('status=late');
        $this->assertSame(['2026-12-02'], array_column($late->json('data'), 'date'));
        $late->assertJsonPath('totals.absent', 1)->assertJsonPath('totals.days', 5)->assertJsonPath('meta.total', 1);   // totals ignore the issue filter
        $this->assertSame(['2026-12-03', '2026-12-07'], array_column($q('per_page=2&page=2')->json('data'), 'date'));
        $this->assertSame(['2026-12-07'], array_column($q('status=absent')->json('data'), 'date'));
        $annual = LeaveType::query()->where('code', 'annual')->value('id');
        $sick = LeaveType::query()->where('code', 'sick')->value('id');
        $this->assertSame(['2026-12-03'], array_column($q("status=leave&leave_type_id={$annual}")->json('data'), 'date'));
        $this->assertSame([], $q("status=leave&leave_type_id={$sick}")->json('data'));
        $all = $q('');
        // Without filters: working days only (no holiday, rostered day off or weekend).
        $this->assertSame(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-07', '2026-12-09'], array_column($all->json('data'), 'date'));
        $all->assertJsonPath('totals.late', 1)->assertJsonPath('totals.absent', 1)->assertJsonPath('totals.leave', 1);
        $api->getJson($url('status=nonsense'))->assertStatus(422);
    }

    public function test_monthly_filters_and_excel_export(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->week();
        $staff->update(['name' => 'សុខា គឹម']);
        $api = $this->actingAsTenantUser($admin);

        $this->assertSame([$staff->id], array_column(array_column($api->getJson('/api/v1/reports/monthly?month=2026-12&status=late')->json('data'), 'user'), 'id'));
        $annual = LeaveType::query()->where('code', 'annual')->value('id');
        $this->assertCount(1, $api->getJson("/api/v1/reports/monthly?month=2026-12&leave_type_id={$annual}")->json('data'));
        $default = Shift::query()->where('is_default', true)->value('id');
        $this->assertCount(3, $api->getJson("/api/v1/reports/monthly?month=2026-12&shift_id={$default}")->json('data'));

        $response = $api->get('/api/v1/reports/export?type=monthly&format=xlsx&month=2026-12&status=late')->assertOk();
        $this->assertSame('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('acme-attendance-monthly-2026-12.xlsx', (string) $response->headers->get('Content-Disposition'));
        $file = tempnam(sys_get_temp_dir(), 'x');
        file_put_contents($file, $response->getContent());
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($file) === true);
        $sheet = (string) $zip->getFromName('xl/worksheets/sheet1.xml');
        $this->assertStringContainsString('សុខា គឹម', $sheet);
        $this->assertStringContainsString('<t xml:space="preserve">Employee ID</t>', $sheet);
        $this->assertStringNotContainsString('Ada Admin', $sheet);   // filtered to people who were late
        $this->assertSame(2, substr_count($sheet, '<row '));
        $zip->close();
        @unlink($file);

        $daily = $api->get("/api/v1/reports/export?type=daily&format=csv&from=2026-12-01&to=2026-12-09&status=absent&user_id={$staff->id}")->assertOk();
        $this->assertStringContainsString('acme-attendance-daily-2026-12-01_2026-12-09.csv', (string) $daily->headers->get('Content-Disposition'));
        $this->assertSame(2, substr_count(trim((string) $daily->getContent()), "\n") + 1);
    }

    public function test_reports_are_scoped_by_role(): void
    {
        ['staff' => $staff, 'supervisor' => $supervisor, 'admin' => $admin] = $this->week();

        $names = fn (User $who) => collect($this->actingAsTenantUser($who)->getJson('/api/v1/reports/monthly?month=2026-12')->json('data'))->pluck('user.name')->sort()->values()->all();
        $this->assertSame(['Ada Admin', 'Sam Supervisor', 'Sokha Kim'], $names($admin));
        $this->assertSame(['Sam Supervisor', 'Sokha Kim'], $names($supervisor));
        $this->assertSame(['Sokha Kim'], $names($staff));
        $this->actingAsTenantUser($staff)->getJson('/api/v1/dashboard')->assertForbidden();
    }

    public function test_dashboard_shows_who_is_in_today(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->week();
        $this->workDay($staff, '2026-12-09');
        $this->at('2026-12-09 17:30');

        $this->actingAsTenantUser($admin)->getJson('/api/v1/dashboard')->assertOk()
            ->assertJsonPath('data.totals.active_employees', 3)
            ->assertJsonPath('data.totals.attended', 1)
            ->assertJsonPath('data.totals.absent', 2)
            ->assertJsonPath('data.attendance.0.user.name', 'Sokha Kim');
    }

    public function test_csv_export_is_excel_friendly_and_safe(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->week();
        $staff->update(['name' => '=HYPERLINK("http://evil")']);

        $response = $this->actingAsTenantUser($admin)->get('/api/v1/reports/export?month=2026-12')->assertOk();
        $this->assertStringContainsString('attachment; filename="acme-attendance-monthly-2026-12.csv"', $response->headers->get('Content-Disposition'));
        $csv = $response->getContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF\"Employee ID\",Name", $csv);
        $this->assertStringContainsString('KH-0241,"\'=HYPERLINK(""http://evil"")"', $csv);

        $daily = $this->actingAsTenantUser($admin)->get('/api/v1/reports/export?month=2026-12&type=daily')->getContent();
        $this->assertStringContainsString('2026-12-02,KH-0241', $daily);
        $this->assertStringContainsString('IN 08:25 (late)', $daily);
    }

    public function test_admins_build_their_own_company_structure(): void
    {
        ['admin' => $admin, 'supervisor' => $supervisor] = $this->company();
        $hq = Department::query()->where('code', 'HQ')->value('id');
        $api = $this->actingAsTenantUser($admin);

        $branch = $api->postJson('/api/v1/departments', ['name' => 'Siem Reap Branch', 'code' => 'SR', 'kind' => 'branch', 'parent_id' => $hq])->assertCreated()->json('data.id');
        $api->postJson('/api/v1/departments', ['name' => 'Front Desk', 'kind' => 'team', 'parent_id' => $branch, 'head_user_id' => $supervisor->id])->assertCreated();
        $api->postJson('/api/v1/departments', ['name' => 'Dup', 'code' => 'SR'])->assertUnprocessable();

        $tree = collect($api->getJson('/api/v1/departments')->assertOk()->json('data'))->keyBy('name');
        $this->assertSame($branch, $tree['Front Desk']['parent_id']);
        $this->assertSame('Sam Supervisor', $tree['Front Desk']['head']['name']);
        $this->actingAsTenantUser($supervisor)->postJson('/api/v1/departments', ['name' => 'Rogue'])->assertForbidden();
    }

    public function test_admins_rename_and_remove_units_without_losing_people(): void
    {
        ['admin' => $admin, 'staff' => $staff, 'supervisor' => $supervisor] = $this->company();
        $hq = Department::query()->where('code', 'HQ')->value('id');
        $api = $this->actingAsTenantUser($admin);
        $branch = $api->postJson('/api/v1/departments', ['name' => 'Branch', 'kind' => 'branch', 'parent_id' => $hq])->assertCreated()->json('data.id');
        $team = $api->postJson('/api/v1/departments', ['name' => 'Team A', 'kind' => 'team', 'parent_id' => $branch])->assertCreated()->json('data.id');
        $staff->update(['department_id' => $branch]);

        $api->patchJson("/api/v1/departments/{$branch}", ['name' => 'Siem Reap Branch', 'kind' => 'department'])->assertOk();
        $this->assertSame('Siem Reap Branch', Department::query()->find($branch)->name);

        // Its sub-unit can't take in the people of the unit being removed.
        $api->deleteJson("/api/v1/departments/{$branch}", ['move_to' => $team])->assertStatus(422)->assertJsonPath('error', 'INVALID_PARENT');
        // Removed with people and a sub-unit in it: both move up to the unit above.
        $api->deleteJson("/api/v1/departments/{$branch}")->assertNoContent();
        $this->assertNull(Department::query()->find($branch));
        $this->assertSame($hq, Department::query()->find($team)->parent_id);
        $this->assertSame($hq, $staff->fresh()->department_id);

        // Or to a unit the admin picks.
        $api->deleteJson("/api/v1/departments/{$team}", ['move_to' => $hq])->assertNoContent();
        $this->actingAsTenantUser($supervisor)->deleteJson("/api/v1/departments/{$hq}")->assertForbidden();
    }

    public function test_supervisors_add_staff_to_their_own_department_only(): void
    {
        ['supervisor' => $supervisor, 'department' => $department, 'admin' => $admin] = $this->company();
        $finance = Department::factory()->create(['name' => 'Finance']);
        $api = $this->actingAsTenantUser($supervisor);

        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0300', 'phone' => '012 000 104', 'name' => 'Dara Chan', 'department_id' => $department->id])
            // Staff sign in with their QR code, so no password is shown or asked to be changed.
            ->assertCreated()->assertJsonPath('data.role', 'staff')->assertJsonPath('data.must_change_password', false)
            ->assertJsonPath('password', null);
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0301', 'phone' => '012 000 105', 'name' => 'Elsewhere', 'department_id' => $finance->id])->assertForbidden();
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0302', 'phone' => '012 000 106', 'name' => 'Boss', 'role' => 'admin', 'department_id' => $department->id])->assertForbidden();

        $visible = collect($api->getJson('/api/v1/employees')->json('data'))->pluck('name')->all();
        $this->assertContains('Dara Chan', $visible);
        $this->assertNotContains($admin->name, $visible);
        $api->getJson("/api/v1/employees/{$admin->id}/invite")->assertForbidden();
    }

    public function test_staff_cannot_manage_people_and_invite_codes_link_the_app(): void
    {
        ['staff' => $staff, 'admin' => $admin] = $this->company();

        $this->actingAsTenantUser($staff)->getJson('/api/v1/employees')->assertForbidden();
        $this->actingAsTenantUser($staff)->postJson('/api/v1/employees', ['employee_code' => 'X', 'phone' => '012 000 107', 'name' => 'X'])->assertForbidden();
        $this->actingAsTenantUser($admin)->getJson("/api/v1/employees/{$staff->id}/invite")
            ->assertOk()->assertJsonPath('employee_code', 'KH-0241')
            ->assertJson(fn ($json) => $json->where('payload', fn (string $p) => (bool) preg_match('/^khatt-invite:acme:KH-0241:[0-9a-f]{32}$/', $p))->etc());
    }

    public function test_an_empty_password_from_the_form_generates_a_temporary_one(): void
    {
        ['admin' => $admin] = $this->company();

        // The web form sends every field, with empty strings for the ones left blank.
        $response = $this->actingAsTenantUser($admin)->postJson('/api/v1/employees', [
            'employee_code' => 'KH-0600', 'name' => 'Blank Password', 'email' => 'blank@example.test', 'phone' => '012 000 108', 'position' => '',
            'role' => 'supervisor', 'password' => '', 'hire_date' => '', 'language' => 'en',
        ])->assertCreated();

        $generated = $response->json('password');
        $this->assertIsString($generated);
        $person = User::query()->where('employee_code', 'KH-0600')->firstOrFail();
        $this->assertTrue(Hash::check($generated, $person->password));
        $this->assertTrue($person->must_change_password);

        $this->actingAsTenantUser($admin)->postJson('/api/v1/employees', ['employee_code' => 'KH-0601', 'phone' => '012 000 109', 'name' => 'Chosen Password', 'password' => 'chosen-pass-1'])
            ->assertCreated()->assertJsonPath('password', null);
        $this->assertTrue(Hash::check('chosen-pass-1', User::query()->where('employee_code', 'KH-0601')->value('password')));
    }

    public function test_plan_limits_cap_admin_and_employee_seats(): void
    {
        ['tenant' => $tenant, 'admin' => $admin] = $this->company();
        $api = $this->actingAsTenantUser($admin);

        $api->postJson('/api/v1/employees', ['employee_code' => 'ADMIN2', 'phone' => '012 000 110', 'name' => 'Second Admin', 'role' => 'admin'])->assertCreated();
        $api->postJson('/api/v1/employees', ['employee_code' => 'ADMIN3', 'phone' => '012 000 111', 'name' => 'Third Admin', 'role' => 'admin'])->assertCreated();
        $api->postJson('/api/v1/employees', ['employee_code' => 'ADMIN4', 'phone' => '012 000 112', 'name' => 'Fourth Admin', 'role' => 'admin'])
            ->assertUnprocessable()->assertJsonPath('error', 'ADMIN_LIMIT');

        $tenant->update(['max_employees' => User::query()->active()->count()]);
        $this->app['cache']->flush();
        $api->postJson('/api/v1/employees', ['employee_code' => 'KH-0999', 'phone' => '012 000 113', 'name' => 'One Too Many'])
            ->assertUnprocessable()->assertJsonPath('error', 'EMPLOYEE_LIMIT');
    }
}
