<?php

namespace App\Console\Commands;

use App\Enums\RequestStatus;
use App\Enums\Role;
use App\Models\AttendanceCorrection;
use App\Models\AttendancePunch;
use App\Models\CorrectionType;
use App\Models\Department;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Location;
use App\Models\OvertimeRequest;
use App\Models\ScheduleOverride;
use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\Timetable;
use App\Models\User;
use App\Services\ApprovalWorkflow;
use App\Services\HolidayImporter;
use App\Services\LeaveLedger;
use App\Services\LeaveService;
use App\Services\WorkCalendar;
use App\Tenancy\TenantDatabase;
use App\Tenancy\TenantManager;
use App\Tenancy\TenantProvisioner;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Throwable;

/**
 * Creates a platform owner account and a demo company full of realistic
 * attendance, leave and request data, so every screen has something to show.
 */
#[Signature('demo:seed {--code=demo : Company code for the demo tenant} {--fresh : Drop the demo company first if it exists} {--if-missing : Do nothing when the company already exists} {--without-owner : Skip the demo platform owner (its password is public, so never create it on a public server)}')]
#[Description('Create a demo company with staff, a month of attendance and pending requests')]
class SeedDemo extends Command
{
    private const PASSWORD = 'demo1234';

    /** @var list<array{0: string, 1: string, 2: string}> name, position, department code */
    private const PEOPLE = [
        ['Sokha Kim', 'Operations Officer', 'OPS'], ['Dara Chan', 'Warehouse Lead', 'OPS'], ['Sreymom Heng', 'Logistics Assistant', 'OPS'],
        ['Vibol Phan', 'Driver', 'OPS'], ['Chenda Ly', 'Accountant', 'FIN'], ['Rithy Sok', 'Cashier', 'FIN'],
        ['Bopha Keo', 'Sales Executive', 'SAL'], ['Visal Meas', 'Sales Executive', 'SAL'], ['Sophea Nhem', 'Marketing Officer', 'SAL'],
        ['Kosal Ouk', 'Developer', 'IT'], ['Malis Chea', 'IT Support', 'IT'], ['Piseth Tep', 'Receptionist', 'SR-FD'],
        ['Nary Seng', 'Guest Relations', 'SR-FD'], ['Vannak Pich', 'Security', 'SR-FD'],
    ];

    public function handle(TenantProvisioner $provisioner, TenantManager $tenancy, TenantDatabase $databases, LeaveService $leave, WorkCalendar $calendar): int
    {
        mt_srand(2026);
        $code = (string) $this->option('code');

        if ($this->option('if-missing') && Tenant::query()->where('code', $code)->exists()) {
            $this->components->info("Company “{$code}” already exists.");

            return self::SUCCESS;
        }

        $owner = $this->option('without-owner')
            ? null
            : SuperAdmin::query()->firstOrCreate(['email' => 'owner@khcolo.app'], ['name' => 'Platform Owner', 'password' => self::PASSWORD]);

        if ($existing = Tenant::query()->where('code', $code)->first()) {
            if (! $this->option('fresh')) {
                $this->components->warn("Company “{$code}” already exists. Use --fresh to rebuild it.");

                return self::FAILURE;
            }
            if ($databases->exists($existing->database)) {
                $databases->drop($existing->database);
            }
            $existing->delete();
        }

        $now = CarbonImmutable::now('Asia/Phnom_Penh');
        $result = $provisioner->create(
            ['name' => 'Angkor Trading Co., Ltd.', 'code' => $code, 'contact_name' => 'Chantha Mao', 'contact_email' => 'hr@angkor-trading.test', 'plan' => 'business', 'max_employees' => 100, 'expires_at' => $now->addYear()->toDateString()],
            [
                ['name' => 'Chantha Mao', 'employee_code' => 'ADMIN1', 'email' => 'chantha@angkor-trading.test', 'password' => self::PASSWORD],
                ['name' => 'Ratana Vong', 'employee_code' => 'ADMIN2', 'email' => 'ratana@angkor-trading.test', 'password' => self::PASSWORD],
                ['name' => 'Samnang Yim', 'employee_code' => 'ADMIN3', 'email' => 'samnang@angkor-trading.test', 'password' => self::PASSWORD],
            ],
        );
        $tenant = $result['tenant'];
        $tenancy->initialize($tenant);
        User::query()->update(['must_change_password' => false]);
        User::query()->where('employee_code', 'ADMIN1')->update(['position' => 'HR Manager']);
        User::query()->where('employee_code', 'ADMIN2')->update(['position' => 'Finance Director']);
        User::query()->where('employee_code', 'ADMIN3')->update(['position' => 'General Manager']);

        $office = Location::query()->create(['name' => 'KHCOLO Office', 'code' => 'KHC', 'address' => 'Phnom Penh', 'kind' => 'circle', 'latitude' => 11.5991759, 'longitude' => 104.8754808, 'radius_meters' => 150, 'ip_ranges' => ['203.0.113.0/24'], 'qr_secret' => str()->random(40)]);
        $branchSite = Location::query()->create(['name' => 'Siem Reap Branch', 'code' => 'SR', 'address' => 'Sivatha Blvd, Siem Reap', 'kind' => 'circle', 'latitude' => 13.3633, 'longitude' => 103.8564, 'radius_meters' => 120, 'ip_ranges' => [], 'qr_secret' => str()->random(40)]);

        $hq = Department::query()->where('code', 'HQ')->firstOrFail();
        $hq->locations()->sync([$office->id]);
        $departments = ['OPS' => Department::query()->create(['name' => 'Operations', 'code' => 'OPS', 'kind' => 'department', 'parent_id' => $hq->id]),
            'FIN' => Department::query()->create(['name' => 'Finance', 'code' => 'FIN', 'kind' => 'department', 'parent_id' => $hq->id]),
            'SAL' => Department::query()->create(['name' => 'Sales & Marketing', 'code' => 'SAL', 'kind' => 'department', 'parent_id' => $hq->id]),
            'IT' => Department::query()->create(['name' => 'IT', 'code' => 'IT', 'kind' => 'department', 'parent_id' => $hq->id])];
        $branch = Department::query()->create(['name' => 'Siem Reap Branch', 'code' => 'SR', 'kind' => 'branch', 'parent_id' => $hq->id]);
        $branch->locations()->sync([$branchSite->id]);
        $departments['SR-FD'] = Department::query()->create(['name' => 'Front Desk', 'code' => 'SR-FD', 'kind' => 'team', 'parent_id' => $branch->id]);
        foreach (['OPS', 'FIN', 'SAL', 'IT'] as $d) {
            $departments[$d]->locations()->sync([$office->id]);
        }
        $departments['SR-FD']->locations()->sync([$branchSite->id]);
        User::query()->where('role', Role::Admin)->update(['department_id' => $hq->id]);

        $staff = collect();
        foreach (self::PEOPLE as $i => [$name, $position, $dept]) {
            $staff->push(User::query()->create([
                'employee_code' => sprintf('KH-%04d', 241 + $i), 'name' => $name, 'email' => str($name)->lower()->replace(' ', '.')->append('@angkor-trading.test')->toString(),
                'phone' => '+855 12 '.mt_rand(100, 999).' '.mt_rand(100, 999), 'password' => self::PASSWORD, 'role' => Role::Staff, 'department_id' => $departments[$dept]->id,
                'position' => $position, 'hire_date' => $now->subMonths(mt_rand(4, 60))->toDateString(), 'status' => 'active', 'language' => $i % 3 === 0 ? 'km' : 'en',
            ]));
        }
        // Department heads are supervisors.
        foreach (['OPS' => 'Dara Chan', 'FIN' => 'Chenda Ly', 'SAL' => 'Bopha Keo', 'IT' => 'Kosal Ouk', 'SR-FD' => 'Piseth Tep'] as $dept => $head) {
            $user = $staff->firstWhere('name', $head);
            $user->update(['role' => Role::Supervisor, 'position' => $user->position === 'Warehouse Lead' ? 'Operations Manager' : $user->position.' (Head)']);
            $departments[$dept]->update(['head_user_id' => $user->id]);
        }
        $branch->update(['head_user_id' => $staff->firstWhere('name', 'Piseth Tep')->id]);

        try {
            app(HolidayImporter::class)->import('KH', $now->year);
        } catch (Throwable) {
            foreach (['-01-01' => 'International New Year Day', '-11-09' => 'Independence Day', '-12-10' => 'International Human Rights Day'] as $md => $name) {
                Holiday::query()->firstOrCreate(['date' => $now->year.$md], ['name' => $name, 'type' => 'public', 'source' => 'manual']);
            }
        }

        $leave->rollover($now);
        $everyone = User::query()->get();
        $from = $now->subWeeks(4)->startOfWeek();
        $lateTakers = $everyone->random(4)->pluck('id')->all();

        $this->leaveAndRequests($everyone, $now, $leave);
        ScheduleOverride::query()->create(['user_id' => $staff->firstWhere('name', 'Vannak Pich')->id, 'start_date' => $now->subDays(3)->toDateString(), 'end_date' => $now->subDays(3)->toDateString(), 'kind' => 'day_off', 'note' => 'Worked the weekend event']);

        $approvedLeave = LeaveRequest::query()->where('status', RequestStatus::Approved)->where('part', 'full')->get();
        $punches = 0;
        foreach ($everyone as $user) {
            foreach (CarbonPeriod::create($from->toDateString(), $now->toDateString()) as $date) {
                $date = CarbonImmutable::parse($date->toDateString(), 'Asia/Phnom_Penh');
                $day = $calendar->day($user, $date);
                $onLeave = $approvedLeave->contains(fn ($l) => $l->user_id === $user->id && $l->start_date->toDateString() <= $date->toDateString() && $l->end_date->toDateString() >= $date->toDateString());
                if (! $day['working'] || $onLeave || mt_rand(1, 100) <= 3) {
                    continue;
                }
                $site = $user->department?->code === 'SR-FD' ? $branchSite : $office;
                $lateChance = in_array($user->id, $lateTakers, true) ? 25 : 5;
                foreach ($day['shift']->timetables as $t) {
                    $start = CarbonImmutable::parse($date->toDateString().' '.$t->start_time, 'Asia/Phnom_Penh');
                    $end = CarbonImmutable::parse($date->toDateString().' '.$t->end_time, 'Asia/Phnom_Penh');
                    $in = $start->addMinutes(mt_rand(1, 100) <= $lateChance ? mt_rand(11, 38) : mt_rand(-18, 6));
                    $out = $end->addMinutes(mt_rand(1, 100) <= 3 ? -mt_rand(10, 45) : mt_rand(0, 14));
                    foreach (['in' => [$in, $start], 'out' => [$out, $end]] as $type => [$at, $scheduled]) {
                        if ($at->greaterThan($now) || ($type === 'out' && mt_rand(1, 100) <= 2 && ! $date->isSameDay($now))) {
                            continue;
                        }
                        $offset = (int) round($scheduled->diffInMinutes($at, false));
                        $status = $type === 'in' ? ($offset > $t->late_grace_minutes ? 'late' : 'normal') : ($offset < 0 ? 'early' : 'normal');
                        AttendancePunch::query()->create([
                            'user_id' => $user->id, 'work_date' => $date->toDateString(), 'timetable_id' => $t->id, 'type' => $type, 'punched_at' => $at,
                            'status' => $status, 'offset_minutes' => $offset, 'mode' => 'office', 'source' => 'app', 'verified_by' => mt_rand(1, 10) > 2 ? 'gps' : 'ip',
                            'latitude' => $site->latitude + mt_rand(-60, 60) / 100000, 'longitude' => $site->longitude + mt_rand(-60, 60) / 100000,
                            'accuracy' => mt_rand(4, 22), 'mocked' => false, 'ip' => '203.0.113.'.mt_rand(10, 250), 'device' => mt_rand(0, 1) ? 'iPhone 15' : 'Galaxy A54',
                            'location_id' => $site->id, 'distance_meters' => mt_rand(3, 90),
                        ]);
                        $punches++;
                    }
                }
            }
        }

        $tenancy->end();
        $this->components->info("Demo company “{$tenant->name}” is ready ({$everyone->count()} people, {$punches} punches).");
        $this->table(['Sign in as', 'Company', 'ID / email', 'Password'], array_values(array_filter([
            $owner ? ['Platform owner (super admin)', '—', $owner->email, self::PASSWORD] : null,
            ['Company admin', $code, 'ADMIN1', self::PASSWORD],
            ['Supervisor (Operations head)', $code, 'KH-0242', self::PASSWORD],
            ['Staff', $code, 'KH-0241', self::PASSWORD],
        ])));

        return self::SUCCESS;
    }

    /**
     * @param  Collection<int, User>  $people
     */
    private function leaveAndRequests($people, CarbonImmutable $now, LeaveService $leave): void
    {
        $types = LeaveType::query()->get()->keyBy('code');
        $byName = $people->keyBy('name');
        $headOf = fn (User $u) => app(ApprovalWorkflow::class)->approverFor($u)?->id;
        $workdays = fn (int $back) => collect(range($back, 1))->map(fn ($d) => $now->subDays($d))->reject(fn ($d) => $d->isWeekend())->values();
        $past = $workdays(30);
        $ahead = collect(range(1, 40))->map(fn ($d) => $now->addDays($d))->reject(fn ($d) => $d->isWeekend())->values();

        $make = function (string $name, string $type, CarbonImmutable $start, CarbonImmutable $end, string $reason, RequestStatus $status, string $part = 'full', ?string $note = null) use ($byName, $types, $headOf, $leave) {
            $user = $byName[$name];
            $days = $leave->countDays($user, $start, $end, $part);
            $approver = $headOf($user);
            $request = LeaveRequest::query()->create([
                'user_id' => $user->id, 'leave_type_id' => $types[$type]->id, 'start_date' => $start->toDateString(), 'end_date' => $end->toDateString(),
                'part' => $part, 'days' => $days, 'reason' => $reason, 'status' => $status, 'approver_id' => $approver,
                'decided_by' => $status === RequestStatus::Pending ? null : $approver, 'decided_at' => $status === RequestStatus::Pending ? null : $start->subDays(2)->setTime(9, 30),
                'response_note' => $note, 'created_at' => $start->subDays(3)->setTime(8, 40),
            ]);
            if ($status === RequestStatus::Approved) {
                app(LeaveLedger::class)->use($leave->balance($user, $types[$type], $start), (float) $days, $request, User::query()->find($approver));
            }

            return $request;
        };

        $make('Sreymom Heng', 'annual', $past[3], $past[4], 'Family visit in Battambang', RequestStatus::Approved, note: 'Have a good trip');
        $make('Visal Meas', 'sick', $past[9], $past[9], 'Fever', RequestStatus::Approved);
        $make('Rithy Sok', 'annual', $past[14], $past[14], 'Bank appointment', RequestStatus::Approved, 'am');
        $make('Malis Chea', 'annual', $past[6], $past[6], 'Moving house', RequestStatus::Rejected, note: 'Server migration that day — please pick another date');
        $make('Sophea Nhem', 'annual', $now, $now, 'Wedding of a cousin', RequestStatus::Approved);
        $make('Kosal Ouk', 'sick', $now, $now, 'Dentist', RequestStatus::Approved, 'pm');
        $make('Sokha Kim', 'annual', $ahead[5], $ahead[7], 'Trip to Kampot', RequestStatus::Pending);
        $make('Bopha Keo', 'annual', $ahead[2], $ahead[2], 'Parent-teacher meeting', RequestStatus::Pending, 'am');
        $make('Nary Seng', 'special', $ahead[10], $ahead[14], 'Wedding', RequestStatus::Pending);
        $make('Vibol Phan', 'unpaid', $ahead[3], $ahead[3], 'Personal matters', RequestStatus::Pending);

        $forget = CorrectionType::query()->where('code', 'forget')->value('id');
        $normal = CorrectionType::query()->where('code', 'normal')->value('id');
        $morning = Timetable::query()->orderBy('start_time')->first();
        foreach ([['Dara Chan', 1, 'in', '07:55', $forget, 'Forgot to clock in, was at the warehouse gate'], ['Piseth Tep', 2, 'out', '17:05', $normal, 'Phone battery died before checkout'], ['Chenda Ly', 4, 'in', '07:50', $normal, 'Visited the bank on the way (on-site)']] as [$name, $back, $type, $time, $kind, $reason]) {
            $user = $byName[$name];
            AttendanceCorrection::query()->create([
                'user_id' => $user->id, 'work_date' => $workdays(12)[$back]->toDateString(), 'timetable_id' => $type === 'in' ? $morning->id : $morning->id + 1,
                'punch_type' => $type, 'requested_time' => $time, 'correction_type_id' => $kind, 'reason' => $reason, 'status' => RequestStatus::Pending, 'approver_id' => $headOf($user),
            ]);
        }

        foreach ([['Kosal Ouk', 1, '17:00', '20:30', 'Production deploy', RequestStatus::Pending], ['Dara Chan', 2, '17:00', '19:00', 'Stock count', RequestStatus::Pending], ['Bopha Keo', 5, '17:00', '18:30', 'Client dinner prep', RequestStatus::Approved]] as [$name, $back, $s, $e, $reason, $status]) {
            $user = $byName[$name];
            OvertimeRequest::query()->create([
                'user_id' => $user->id, 'work_date' => $workdays(12)[$back]->toDateString(), 'start_time' => $s, 'end_time' => $e,
                'minutes' => (int) CarbonImmutable::parse($s)->diffInMinutes(CarbonImmutable::parse($e)), 'reason' => $reason, 'status' => $status,
                'approver_id' => $headOf($user), 'decided_by' => $status === RequestStatus::Approved ? $headOf($user) : null,
            ]);
        }
    }
}
