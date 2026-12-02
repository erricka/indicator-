<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Permission;
use App\Enums\PunchType;
use App\Enums\WorkMode;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\AttendanceAudit;
use App\Models\AttendancePunch;
use App\Models\Timetable;
use App\Models\User;
use App\Services\AttendanceService;
use App\Services\TenantSettings;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Staff check-in control: HR and supervisors review, add, fix or remove
 * punches for the people they manage. Every change is audited with a reason.
 */
class PunchController extends Controller
{
    public function __construct(private AttendanceService $attendance, private TenantSettings $settings) {}

    public function index(Request $request): JsonResponse
    {
        $actor = $request->user();
        $from = $request->date('from') ?? now()->startOfDay();
        $to = $request->date('to') ?? $from;
        $punches = AttendancePunch::query()
            ->with(['user:id,name,employee_code,department_id', 'location:id,name,code', 'timetable:id,name'])
            ->whereBetween('work_date', [$from->toDateString(), $to->toDateString()])
            ->whereIn('user_id', User::query()->withTrashed()->visibleTo($actor)->select('id'))
            ->when($request->integer('user_id'), fn ($q, $id) => $q->where('user_id', $id))
            ->orderBy('punched_at')
            ->get()
            ->map(fn (AttendancePunch $p) => $this->present($p));

        return response()->json(['data' => $punches]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', Rule::exists('tenant.users', 'id')],
            'work_date' => ['required', 'date'],
            'timetable_id' => ['nullable', 'integer', Rule::exists('tenant.timetables', 'id')],
            'type' => ['required', Rule::in(['in', 'out'])],
            'time' => ['required', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:250'],
        ]);
        $employee = User::query()->findOrFail($data['user_id']);
        $this->authorizeFor($request->user(), $employee);

        $exists = AttendancePunch::query()->where('user_id', $employee->id)->whereDate('work_date', $data['work_date'])
            ->where('timetable_id', $data['timetable_id'] ?? null)->where('type', $data['type'])->exists();
        if ($exists) {
            throw new ApiException('ALREADY_PUNCHED', 'That punch already exists. Edit it instead.', 409);
        }
        $timetable = isset($data['timetable_id']) ? Timetable::query()->find($data['timetable_id']) : null;
        $at = $timetable?->at($data['work_date'], $data['time'], $this->settings->timezone()) ?? CarbonImmutable::parse($data['work_date'].' '.$data['time'], $this->settings->timezone());
        [$status, $offset] = $this->attendance->gradeAt($timetable, PunchType::from($data['type']), $data['work_date'], $at);

        $punch = AttendancePunch::query()->create([
            'user_id' => $employee->id, 'work_date' => $data['work_date'], 'timetable_id' => $timetable?->id,
            'type' => $data['type'], 'punched_at' => $at, 'status' => $status, 'offset_minutes' => $offset,
            'mode' => WorkMode::Office, 'source' => 'admin', 'verified_by' => 'admin', 'note' => $data['reason'],
            'created_by' => $request->user()->id,
        ]);
        $this->audit($punch, $request->user(), 'create', null, $data['reason']);

        return response()->json(['data' => $this->present($punch->load('user', 'location', 'timetable'))], 201);
    }

    public function update(Request $request, AttendancePunch $punch): JsonResponse
    {
        $this->authorizeFor($request->user(), $punch->user);
        $data = $request->validate([
            'time' => ['required', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:250'],
        ]);
        $before = $punch->only(['punched_at', 'status', 'offset_minutes']);
        $date = $punch->work_date->toDateString();
        $at = $punch->timetable?->at($date, $data['time'], $this->settings->timezone()) ?? CarbonImmutable::parse($date.' '.$data['time'], $this->settings->timezone());
        [$status, $offset] = $this->attendance->gradeAt($punch->timetable, $punch->type, $date, $at);
        $punch->update(['punched_at' => $at, 'status' => $status, 'offset_minutes' => $offset]);
        $this->audit($punch, $request->user(), 'update', $before, $data['reason']);

        return response()->json(['data' => $this->present($punch->load('user', 'location', 'timetable'))]);
    }

    public function destroy(Request $request, AttendancePunch $punch): JsonResponse
    {
        $this->authorizeFor($request->user(), $punch->user);
        $reason = $request->validate(['reason' => ['required', 'string', 'max:250']])['reason'];
        $this->audit($punch, $request->user(), 'delete', $punch->only(['work_date', 'timetable_id', 'type', 'punched_at', 'status']), $reason);
        $punch->delete();

        return response()->json(null, 204);
    }

    public function audits(Request $request): JsonResponse
    {
        $actor = $request->user();
        $audits = AttendanceAudit::query()->with('actor:id,name')
            ->whereIn('employee_id', User::query()->withTrashed()->visibleTo($actor)->select('id'))
            ->when($request->integer('user_id'), fn ($q, $id) => $q->where('employee_id', $id))
            ->latest('id')->limit(200)->get();

        return response()->json(['data' => $audits]);
    }

    public function selfie(Request $request, AttendancePunch $punch): StreamedResponse
    {
        $this->authorizeFor($request->user(), $punch->user, allowSelf: true);
        abort_if($punch->selfie_path === null, 404);

        return Storage::disk('local')->response($punch->selfie_path);
    }

    private function authorizeFor(User $actor, User $employee, bool $allowSelf = false): void
    {
        $ok = ($allowSelf && $actor->is($employee))
            || (($actor->hasPermission(Permission::CheckinControl) || $actor->hasPermission(Permission::CorrectionsEdit)) && $actor->manages($employee));
        if (! $ok) {
            throw new ApiException('FORBIDDEN', 'You cannot change attendance for this person.', 403);
        }
    }

    private function audit(AttendancePunch $punch, User $actor, string $action, ?array $before, string $reason): void
    {
        AttendanceAudit::query()->create([
            'punch_id' => $action === 'delete' ? null : $punch->id,
            'employee_id' => $punch->user_id,
            'actor_id' => $actor->id,
            'action' => $action,
            'before' => $before,
            'after' => $action === 'delete' ? null : $punch->only(['work_date', 'timetable_id', 'type', 'punched_at', 'status']),
            'reason' => $reason,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function present(AttendancePunch $p): array
    {
        $tz = $this->settings->timezone();

        return [
            'id' => $p->id,
            'user' => $p->user ? ['id' => $p->user->id, 'name' => $p->user->name, 'employee_code' => $p->user->employee_code] : null,
            'work_date' => $p->work_date->toDateString(),
            'session' => $p->timetable?->name,
            'timetable_id' => $p->timetable_id,
            'type' => $p->type->value,
            'time' => $p->punched_at->setTimezone($tz)->format('H:i'),
            'at' => $p->punched_at->toIso8601String(),
            'status' => $p->status,
            'offset_minutes' => $p->offset_minutes,
            'mode' => $p->mode->value,
            'source' => $p->source,
            'verified_by' => $p->verified_by,
            'site' => $p->location ? ['id' => $p->location->id, 'name' => $p->location->name, 'code' => $p->location->code] : null,
            'distance_meters' => $p->distance_meters,
            'latitude' => $p->latitude,
            'longitude' => $p->longitude,
            'accuracy' => $p->accuracy,
            'ip' => $p->ip,
            'has_selfie' => $p->selfie_path !== null,
            'note' => $p->note,
        ];
    }
}
