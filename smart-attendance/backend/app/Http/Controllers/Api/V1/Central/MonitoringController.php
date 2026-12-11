<?php

namespace App\Http\Controllers\Api\V1\Central;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\AttendancePunch;
use App\Models\DeviceToken;
use App\Models\PlatformAuditEntry;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantManager;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The platform owner's health view: every company's size, use and push
 * delivery, the databases' sizes, and company setups that failed.
 */
class MonitoringController extends Controller
{
    public function index(Request $request, TenantManager $tenancy): JsonResponse
    {
        $build = fn () => $this->snapshot($tenancy);
        $data = $request->boolean('fresh') ? $build() : Cache::remember('platform.monitoring', 120, $build);
        $scope = $request->user()->tenantIds();
        if ($scope !== null) {
            // Sub-admins see their own companies only, and nothing platform-wide.
            $companies = array_values(array_filter($data['companies'], fn (array $c) => in_array($c['id'], $scope, true)));
            $count = fn (string $status) => count(array_filter($companies, fn ($c) => $c['status'] === $status));
            $data = [
                'generated_at' => $data['generated_at'],
                'totals' => [
                    'companies' => count($companies), 'active' => $count(Tenant::STATUS_ACTIVE), 'suspended' => $count(Tenant::STATUS_SUSPENDED),
                    'expired' => count(array_filter($companies, fn ($c) => $c['expired'])),
                    'employees' => array_sum(array_map(fn ($c) => (int) $c['employees'], $companies)),
                    'checkins_today' => array_sum(array_map(fn ($c) => (int) $c['checkins_today'], $companies)),
                    'database_mb' => round(array_sum(array_map(fn ($c) => (float) $c['database_mb'], $companies)), 1),
                    'central_mb' => null,
                    'push_sent_7d' => array_sum(array_map(fn ($c) => $c['push']['sent'], $companies)),
                    'push_failed_7d' => array_sum(array_map(fn ($c) => $c['push']['failed'], $companies)),
                    'failed_setups' => 0,
                ],
                'companies' => $companies,
                'failed_setups' => [],
            ];
        }

        return response()->json($data);
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(TenantManager $tenancy): array
    {
        $since = now()->subDays(6)->toDateString();
        $push = DB::connection('central')->table('push_stats')->where('date', '>=', $since)
            ->groupBy('tenant_id')->selectRaw('tenant_id, sum(sent) as sent, sum(failed) as failed, sum(gone) as gone')
            ->get()->keyBy('tenant_id');
        $mb = fn (?string $database) => $database ? $this->sizeMb($database) : null;

        $companies = [];
        foreach (Tenant::query()->orderBy('name')->get() as $tenant) {
            $row = [
                'id' => $tenant->id, 'code' => $tenant->code, 'name' => $tenant->name, 'status' => $tenant->status,
                'expired' => $tenant->isExpired(), 'expires_at' => $tenant->expires_at?->toDateString(), 'plan' => $tenant->plan,
                'max_employees' => $tenant->max_employees, 'database_mb' => $mb($tenant->database),
                'employees' => null, 'admins' => null, 'devices' => null, 'checkins_today' => null, 'last_activity' => null, 'error' => null,
                'push' => ['sent' => (int) ($push[$tenant->id]->sent ?? 0), 'failed' => (int) ($push[$tenant->id]->failed ?? 0), 'gone' => (int) ($push[$tenant->id]->gone ?? 0)],
            ];
            try {
                $tenancy->initialize($tenant);
                $today = CarbonImmutable::now($tenant->timezone ?: 'Asia/Phnom_Penh')->toDateString();
                $lastPunch = AttendancePunch::query()->max('punched_at');
                $lastLogin = User::query()->max('last_login_at');
                $row['employees'] = User::query()->active()->count();
                $row['admins'] = User::query()->active()->where('role', Role::Admin)->count();
                $row['devices'] = DeviceToken::query()->count();
                $row['checkins_today'] = AttendancePunch::query()->where('work_date', $today)->where('type', 'in')->count();
                $last = collect([$lastPunch, $lastLogin])->filter()->map(fn ($t) => CarbonImmutable::parse($t))->max();
                $row['last_activity'] = $last?->toIso8601String();
            } catch (Throwable $e) {
                // A company whose database cannot be reached is shown, not hidden.
                report($e);
                $row['error'] = 'Database not reachable';
            }
            $companies[] = $row;
        }
        $tenancy->end();

        $failed = PlatformAuditEntry::query()->where('action', 'company.create_failed')->latest('id')->limit(10)->get()
            ->map(fn (PlatformAuditEntry $e) => ['at' => $e->created_at?->toIso8601String(), 'by' => $e->actor_name, 'code' => $e->after['code'] ?? null, 'name' => $e->after['name'] ?? null, 'error' => $e->after['error'] ?? null]);
        $count = fn (string $status) => count(array_filter($companies, fn ($c) => $c['status'] === $status));

        return [
            'generated_at' => now()->toIso8601String(),
            'totals' => [
                'companies' => count($companies), 'active' => $count(Tenant::STATUS_ACTIVE), 'suspended' => $count(Tenant::STATUS_SUSPENDED),
                'expired' => count(array_filter($companies, fn ($c) => $c['expired'])),
                'employees' => array_sum(array_map(fn ($c) => (int) $c['employees'], $companies)),
                'checkins_today' => array_sum(array_map(fn ($c) => (int) $c['checkins_today'], $companies)),
                'database_mb' => round(array_sum(array_map(fn ($c) => (float) $c['database_mb'], $companies)), 1),
                'central_mb' => $this->sizeMb((string) DB::connection('central')->getDatabaseName()),
                'push_sent_7d' => array_sum(array_map(fn ($c) => $c['push']['sent'], $companies)),
                'push_failed_7d' => array_sum(array_map(fn ($c) => $c['push']['failed'], $companies)),
                'failed_setups' => $failed->count(),
            ],
            'companies' => $companies,
            'failed_setups' => $failed->values(),
        ];
    }

    private function sizeMb(string $database): ?float
    {
        $bytes = DB::connection('central')->selectOne('select pg_database_size(datname) as size from pg_database where datname = ?', [$database])?->size;

        return $bytes === null ? null : round($bytes / 1048576, 1);
    }
}
