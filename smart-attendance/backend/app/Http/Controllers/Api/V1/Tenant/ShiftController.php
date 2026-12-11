<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Shift;
use App\Models\ShiftVersion;
use App\Services\AuditTrail;
use App\Services\TenantSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Shifts: an ordered set of timetables (the gaps between are rest), optionally
 * with different sessions per weekday. Changing a shift's sessions or pattern
 * takes effect on a date; earlier days keep the set-up they had (shift_versions).
 */
class ShiftController extends Controller
{
    public function index(): JsonResponse
    {
        $today = now(app(TenantSettings::class)->timezone())->toDateString();
        $shifts = Shift::query()->with(['timetables', 'versions'])->orderByDesc('is_default')->orderBy('name')->get();

        return response()->json(['data' => $shifts->map(fn (Shift $s) => $this->present($s, $today))]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $shift = DB::connection('tenant')->transaction(function () use ($data, $request) {
            $shift = Shift::query()->create(collect($data)->except(['timetable_ids', 'effective_from', 'change_reason'])->all());
            $this->syncTimetables($shift, $data['timetable_ids']);
            // A new shift has no past: this set-up applies from the beginning.
            ShiftVersion::query()->create([
                'shift_id' => $shift->id, 'effective_from' => ShiftVersion::SINCE, 'timetable_ids' => $data['timetable_ids'],
                'weekdays' => $data['weekdays'] ?? null, 'changed_by' => $request->user()->id,
            ]);

            return $shift;
        });

        return response()->json(['data' => $this->present($shift->load('timetables', 'versions'))], 201);
    }

    public function update(Request $request, Shift $shift): JsonResponse
    {
        $data = $this->validated($request, $shift);
        $today = now(app(TenantSettings::class)->timezone())->toDateString();
        DB::connection('tenant')->transaction(function () use ($shift, $data, $request, $today) {
            if ((isset($data['timetable_ids']) || array_key_exists('weekdays', $data)) && ! $shift->versions()->exists()) {
                // First dated change: keep how the shift was until now as its opening set-up.
                ShiftVersion::query()->create([
                    'shift_id' => $shift->id, 'effective_from' => ShiftVersion::SINCE,
                    'timetable_ids' => $shift->timetables()->pluck('timetables.id')->all(), 'weekdays' => $shift->weekdays,
                ]);
            }
            $shift->update(collect($data)->except(['timetable_ids', 'effective_from', 'change_reason'])->all());
            if (! isset($data['timetable_ids']) && ! array_key_exists('weekdays', $data)) {
                return;
            }
            $current = $shift->versions()->where('effective_from', '<=', $today)->latest('effective_from')->first();
            $ids = $data['timetable_ids'] ?? $current?->timetable_ids ?? $shift->timetables()->pluck('timetables.id')->all();
            $weekdays = array_key_exists('weekdays', $data) ? $data['weekdays'] : ($current?->weekdays ?? $shift->weekdays);
            if (isset($data['timetable_ids'])) {
                $this->syncTimetables($shift, $ids);
            }
            ShiftVersion::query()->updateOrCreate(
                ['shift_id' => $shift->id, 'effective_from' => $data['effective_from'] ?? $today],
                ['timetable_ids' => array_values(array_map('intval', $ids)), 'weekdays' => $weekdays, 'reason' => $data['change_reason'] ?? null, 'changed_by' => $request->user()->id],
            );
        });

        return response()->json(['data' => $this->present($shift->load('timetables', 'versions'), $today)]);
    }

    public function destroy(Shift $shift): JsonResponse
    {
        abort_if($shift->is_default, 409, 'Choose another default shift first.');
        $shift->delete();

        return response()->json(null, 204);
    }

    /**
     * The shift as set up now (its latest sessions), plus its dated set-ups,
     * so a change waiting for its date can be shown.
     *
     * @return array<string, mixed>
     */
    private function present(Shift $shift, ?string $today = null): array
    {
        $today ??= now(app(TenantSettings::class)->timezone())->toDateString();

        return [
            ...$shift->toArray(),
            'versions' => $shift->versions->map(fn (ShiftVersion $v) => [
                'effective_from' => $v->effective_from->toDateString() === ShiftVersion::SINCE ? null : $v->effective_from->toDateString(),
                'timetable_ids' => $v->timetable_ids, 'weekdays' => $v->weekdays, 'reason' => $v->reason, 'upcoming' => $v->effective_from->toDateString() > $today,
            ])->values(),
        ];
    }

    /**
     * @param  list<int>  $ids
     */
    private function syncTimetables(Shift $shift, array $ids): void
    {
        $before = $shift->timetables()->orderBy('shift_timetable.position')->pluck('timetables.id')->all();
        $shift->timetables()->sync(collect($ids)->values()->mapWithKeys(fn ($id, $i) => [$id => ['position' => $i + 1]])->all());
        $after = $shift->timetables()->orderBy('shift_timetable.position')->pluck('timetables.id')->all();
        if ($before !== $after) {
            app(AuditTrail::class)->record('shift.sessions_changed', $shift, ['timetable_ids' => $before], ['timetable_ids' => $after]);
        }
        if ($shift->is_default) {
            Shift::query()->whereKeyNot($shift->id)->update(['is_default' => false]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, ?Shift $shift = null): array
    {
        $req = $shift ? 'sometimes' : 'required';
        $data = $request->validate([
            'name' => [$req, 'string', 'max:100'],
            'color' => ['sometimes', 'string', 'max:9'],
            'is_default' => ['sometimes', 'boolean'],
            'timetable_ids' => [$req, 'array', 'min:1'],
            'timetable_ids.*' => ['integer', Rule::exists('tenant.timetables', 'id')],
            // Sessions per weekday (0 = Sunday … 6 = Saturday); a day left out is a rest day.
            'weekdays' => ['sometimes', 'nullable', 'array'],
            'weekdays.*' => ['array'],
            'weekdays.*.*' => ['integer'],
            'effective_from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'change_reason' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);
        if (isset($data['weekdays'])) {
            $sessions = array_map('intval', $data['timetable_ids'] ?? ($shift?->timetables()->pluck('timetables.id')->all() ?? []));
            $clean = [];
            foreach ($data['weekdays'] as $day => $ids) {
                if (! in_array((string) $day, ['0', '1', '2', '3', '4', '5', '6'], true) || array_diff(array_map('intval', $ids), $sessions) !== []) {
                    throw ValidationException::withMessages(['weekdays' => __('Each weekday can only use the sessions of this shift.')]);
                }
                $clean[(string) $day] = array_values(array_map('intval', $ids));
            }
            $data['weekdays'] = $clean;
        }

        return $data;
    }
}
