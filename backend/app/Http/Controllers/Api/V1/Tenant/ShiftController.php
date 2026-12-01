<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Shift;
use App\Services\AuditTrail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Shifts: an ordered set of timetables (the gaps between are rest).
 */
class ShiftController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['data' => Shift::query()->with('timetables')->orderByDesc('is_default')->orderBy('name')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $shift = DB::connection('tenant')->transaction(function () use ($data) {
            $shift = Shift::query()->create(collect($data)->except('timetable_ids')->all());
            $this->syncTimetables($shift, $data['timetable_ids']);

            return $shift;
        });

        return response()->json(['data' => $shift->load('timetables')], 201);
    }

    public function update(Request $request, Shift $shift): JsonResponse
    {
        $data = $this->validated($request, true);
        DB::connection('tenant')->transaction(function () use ($shift, $data) {
            $shift->update(collect($data)->except('timetable_ids')->all());
            if (isset($data['timetable_ids'])) {
                $this->syncTimetables($shift, $data['timetable_ids']);
            }
        });

        return response()->json(['data' => $shift->load('timetables')]);
    }

    public function destroy(Shift $shift): JsonResponse
    {
        abort_if($shift->is_default, 409, 'Choose another default shift first.');
        $shift->delete();

        return response()->json(null, 204);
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
    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$req, 'string', 'max:100'],
            'color' => ['sometimes', 'string', 'max:9'],
            'is_default' => ['sometimes', 'boolean'],
            'timetable_ids' => [$req, 'array', 'min:1'],
            'timetable_ids.*' => ['integer', Rule::exists('tenant.timetables', 'id')],
        ]);
    }
}
