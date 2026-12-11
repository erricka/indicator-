<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Timetable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Working sessions with their own clock-in/out windows (Morning, Afternoon…).
 */
class TimetableController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['data' => Timetable::query()->orderBy('start_time')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        return response()->json(['data' => Timetable::query()->create($this->validated($request))], 201);
    }

    public function update(Request $request, Timetable $timetable): JsonResponse
    {
        $timetable->update($this->validated($request, true));

        return response()->json(['data' => $timetable]);
    }

    public function destroy(Timetable $timetable): JsonResponse
    {
        $timetable->delete();

        return response()->json(null, 204);
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$req, 'string', 'max:100'],
            'start_time' => [$req, 'date_format:H:i'],
            // An end time at or before the start is an overnight session (e.g. 22:00–06:00), not an error.
            'end_time' => [$req, 'date_format:H:i'],
            'break_minutes' => ['sometimes', 'integer', 'min:0', 'max:240'],
            'checkin_opens_before' => ['sometimes', 'integer', 'min:0', 'max:720'],
            'late_grace_minutes' => ['sometimes', 'integer', 'min:0', 'max:240'],
            'checkout_closes_after' => ['sometimes', 'integer', 'min:0', 'max:720'],
            'require_checkout' => ['sometimes', 'boolean'],
        ]);
    }
}
