<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Department;
use App\Models\LeaveType;
use App\Models\Shift;
use App\Models\User;
use App\Services\FileStore;
use App\Services\ReportService;
use App\Services\TenantSettings;
use App\Support\XlsxWriter;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Reports: admins see everyone, supervisors their department (read-only),
 * staff themselves. Weekends and holidays are never counted as absences.
 */
class ReportController extends Controller
{
    public function __construct(private ReportService $reports, private TenantSettings $settings) {}

    public function dashboard(Request $request): JsonResponse
    {
        $date = $request->date('date') ? CarbonImmutable::parse($request->date('date')->toDateString(), $this->settings->timezone()) : CarbonImmutable::now($this->settings->timezone())->startOfDay();
        $data = $this->reports->dashboard($this->people($request), $date);

        return response()->json(['data' => $data]);
    }

    /**
     * Monthly figures per person. `status` (late, early, absent, missing, leave, present)
     * keeps only people with at least one such day; `leave_type_id` only people who took that leave.
     */
    public function monthly(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->monthlyRows($request)]);
    }

    /**
     * The HR attendance sheet for a month: one per person in scope (narrow with
     * `user_id`, `department_id`, …), each a row per session with the
     * late / early / forgot tallies and the score, ready to print and sign.
     */
    public function sheets(Request $request): JsonResponse
    {
        $people = $this->people($request);
        abort_if($request->integer('user_id') && $people->isEmpty(), 404);
        abort_if($people->count() > 300, 422, 'Too many people for one printout. Choose a department.');
        $month = $this->month($request);

        return response()->json(['data' => $people->map(fn (User $u) => $this->reports->sheet($u, $month))->values()]);
    }

    /**
     * Person × day rows for a date range (at most two months), e.g. the late-arrival,
     * early-leave, absence, missing-punch and leave reports via `status`.
     */
    public function daily(Request $request): JsonResponse
    {
        [$from, $to] = $this->range($request);
        $issues = $this->issues($request);
        // Every working day in range; the issue filter is applied after, so the totals stay whole.
        $all = $this->reports->dailyReport($this->people($request), $from, $to, [], $this->leaveCode($request));
        $count = fn (array $only) => array_values(array_filter($all, fn (array $r) => $this->reports->dayMatches($r, $only)));
        $rows = $issues === [] ? $all : $count($issues);
        $perPage = min(max($request->integer('per_page', 100), 1), 500);
        $last = max(1, (int) ceil(count($rows) / $perPage));
        $page = min(max($request->integer('page', 1), 1), $last);

        return response()->json([
            'data' => array_slice($rows, ($page - 1) * $perPage, $perPage),
            'meta' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'total' => count($rows), 'current_page' => $page, 'last_page' => $last],
            'totals' => collect(['late', 'early', 'absent', 'missing', 'leave'])->mapWithKeys(fn ($i) => [$i => count($count([$i]))])->put('days', count($all)),
        ]);
    }

    /**
     * Person × day grid, e.g. the weekly attendance table on the web.
     */
    public function grid(Request $request): JsonResponse
    {
        $tz = $this->settings->timezone();
        $from = CarbonImmutable::parse(($request->date('from') ?? now($tz)->startOfWeek())->toDateString(), $tz);
        $to = CarbonImmutable::parse(($request->date('to') ?? $from->addDays(6))->toDateString(), $tz);
        abort_if($from->diffInDays($to) > 62, 422, 'Choose at most two months.');
        $people = $this->people($request);
        $days = $this->reports->days($people, $from, $to);

        return response()->json(['data' => $people->map(fn (User $u) => [
            'user' => ['id' => $u->id, 'employee_code' => $u->employee_code, 'name' => $u->name, 'position' => $u->position, 'department' => $u->department?->name],
            'days' => array_values($days[$u->id]),
        ])->values()]);
    }

    /**
     * Download: `type=monthly` (one line per person) or `type=daily` (timesheet, a month or
     * `from`–`to`), as `format=csv` (default) or `xlsx`. Takes the same filters as the screens,
     * and the figures come from the same code, so files and screens always agree.
     *
     * Every file is kept in storage (exports/<company>/<month>/...). With `link=1` the answer
     * is a short-lived signed link to download it straight from storage; otherwise the file itself.
     */
    public function export(Request $request, TenantManager $tenancy, FileStore $files): Response
    {
        $request->validate(['format' => ['nullable', 'in:csv,xlsx'], 'type' => ['nullable', 'in:monthly,daily']]);
        $daily = $request->string('type')->toString() === 'daily';
        $xlsx = $request->string('format')->toString() === 'xlsx';
        if ($daily) {
            [$from, $to] = $request->filled('from') ? $this->range($request) : [$this->month($request)->startOfMonth(), $this->month($request)->endOfMonth()->startOfDay()];
            $table = $this->reports->dailyTable($this->people($request), $from, $to, $this->issues($request), $this->leaveCode($request));
            $period = $from->format('Y-m') === $to->format('Y-m') && $from->day === 1 && $to->isLastOfMonth() ? $from->format('Y-m') : $from->toDateString().'_'.$to->toDateString();
        } else {
            $table = $this->reports->monthlyTable($this->monthlyRows($request));
            $period = $this->month($request)->format('Y-m');
        }
        $name = sprintf('%s-attendance-%s-%s.%s', $tenancy->tenant()->code, $daily ? 'daily' : 'monthly', $period, $xlsx ? 'xlsx' : 'csv');

        $contents = $xlsx ? XlsxWriter::build($table, $daily ? 'Timesheet' : 'Monthly summary') : $this->reports->csv($table);
        $path = $files->putExport($name, $contents);
        if ($request->boolean('link')) {
            return response()->json(['url' => $files->link($path, $name), 'name' => $name, 'expires_in' => 600]);
        }

        return response($contents, 200, [
            'Content-Type' => $xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$name.'"',
        ]);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function monthlyRows(Request $request): array
    {
        $rows = $this->reports->monthly($this->people($request), $this->month($request));
        $issues = $this->issues($request);
        $leave = $this->leaveCode($request);

        return array_values(array_filter($rows, fn (array $r) => ($issues === [] || $this->reports->monthMatches($r, $issues))
            && ($leave === null || ($r['leave_by_type'][$leave] ?? 0) > 0)));
    }

    /**
     * @return list<string>
     */
    private function issues(Request $request): array
    {
        $issues = array_values(array_filter(explode(',', $request->string('status')->toString())));
        abort_if(array_diff($issues, ReportService::ISSUES) !== [], 422, 'Unknown status filter.');

        return $issues;
    }

    private function leaveCode(Request $request): ?string
    {
        return $request->integer('leave_type_id') ? (LeaveType::query()->whereKey($request->integer('leave_type_id'))->value('code') ?? '-') : null;
    }

    /**
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    private function range(Request $request): array
    {
        $tz = $this->settings->timezone();
        $today = CarbonImmutable::now($tz)->startOfDay();
        $from = $request->date('from') ? CarbonImmutable::parse($request->date('from')->toDateString(), $tz) : $today->startOfMonth();
        $to = $request->date('to') ? CarbonImmutable::parse($request->date('to')->toDateString(), $tz) : $today;
        abort_if($to->lessThan($from) || $from->diffInDays($to) > 62, 422, 'Choose at most two months.');

        return [$from, $to];
    }

    /**
     * Who the caller may report on, narrowed by department / site filters.
     *
     * @return Collection<int, User>
     */
    private function people(Request $request): Collection
    {
        $actor = $request->user();
        $query = User::query()->active()->with('department:id,name,default_shift_id');
        if (! $actor->hasPermission(Permission::ReportsViewAll)) {
            $actor->hasPermission(Permission::ReportsViewDepartment)
                ? $query->where(fn ($q) => $q->whereIn('department_id', $actor->managedDepartmentIds())->orWhereKey($actor->id))
                : $query->whereKey($actor->id);
        }

        return $query
            ->when($request->integer('department_id'), fn ($q, $d) => $q->whereIn('department_id', Department::descendantIdsOf([$d])))
            ->when($request->integer('location_id'), fn ($q, $l) => $q->where(fn ($w) => $w->whereHas('locations', fn ($x) => $x->whereKey($l))->orWhereHas('department.locations', fn ($x) => $x->whereKey($l))))
            ->when($request->integer('user_id'), fn ($q, $id) => $q->whereKey($id))
            // Shift: the person's own, else their unit's default, else the company default.
            ->when($request->integer('shift_id'), function ($q, int $shift) {
                $companyDefault = Shift::query()->whereKey($shift)->value('is_default');
                $q->where(fn ($w) => $w->where('shift_id', $shift)->orWhere(fn ($x) => $x->whereNull('shift_id')->where(
                    fn ($y) => $y->whereHas('department', fn ($d) => $d->where('default_shift_id', $shift))
                        ->when($companyDefault, fn ($z) => $z->orWhereDoesntHave('department')->orWhereHas('department', fn ($d) => $d->whereNull('default_shift_id'))),
                )));
            })
            ->when($request->string('search')->toString(), fn ($q, $s) => $q->where(fn ($w) => $w->where('name', 'ilike', "%{$s}%")->orWhere('employee_code', 'ilike', "%{$s}%")))
            ->orderBy('name')
            ->get();
    }

    private function month(Request $request): CarbonImmutable
    {
        $value = $request->string('month')->toString() ?: now($this->settings->timezone())->format('Y-m');
        abort_unless((bool) preg_match('/^\d{4}-\d{2}$/', $value), 422, 'Use month=YYYY-MM.');

        return CarbonImmutable::parse($value.'-01', $this->settings->timezone());
    }
}
