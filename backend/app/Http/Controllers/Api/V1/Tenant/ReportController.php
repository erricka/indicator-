<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Department;
use App\Models\User;
use App\Services\ReportService;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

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

    public function monthly(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->reports->monthly($this->people($request), $this->month($request))]);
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
     * CSV download: `type=monthly` (one line per person) or `type=daily` (timesheet).
     */
    public function export(Request $request, TenantManager $tenancy): Response
    {
        $people = $this->people($request);
        $month = $this->month($request);
        $daily = $request->string('type')->toString() === 'daily';
        $csv = $daily
            ? $this->reports->dailyCsv($people, $month->startOfMonth(), $month->endOfMonth()->startOfDay())
            : $this->reports->monthlyCsv($people, $month);
        $name = sprintf('%s-attendance-%s-%s.csv', $tenancy->tenant()->code, $daily ? 'daily' : 'monthly', $month->format('Y-m'));

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$name.'"',
        ]);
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
