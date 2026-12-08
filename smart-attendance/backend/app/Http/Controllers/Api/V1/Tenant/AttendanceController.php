<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\AttendanceService;
use App\Services\PhoneCheck;
use App\Services\ReportService;
use App\Services\TenantSettings;
use App\Services\WorkCalendar;
use App\Support\UserAgent;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The staff member's own attendance: the clock button, history and calendar.
 */
class AttendanceController extends Controller
{
    public function __construct(private AttendanceService $attendance) {}

    /**
     * Today's sessions, punches and what the big button should do next.
     */
    public function today(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->attendance->today($request->user())]);
    }

    /**
     * Clock in / clock out. Location evidence is checked on the server.
     */
    public function punch(Request $request): JsonResponse
    {
        $data = $request->validate([
            'mode' => ['nullable', Rule::in(['office', 'remote', 'field'])],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'accuracy' => ['nullable', 'numeric', 'min:0'],
            'mocked' => ['nullable', 'boolean'],
            'timestamp' => ['nullable', 'integer'],
            'qr' => ['nullable', 'string', 'max:120'],
            'expected_type' => ['nullable', Rule::in(['in', 'out'])],
            'expected_timetable_id' => ['nullable', 'integer'],
            'device' => ['nullable', 'string', 'max:190'],
            'note' => ['nullable', 'string', 'max:250'],
            'selfie' => ['nullable', 'image', 'max:4096'],
            'selfie_key' => ['nullable', 'string', 'max:255'],
        ]);
        // Clocking in works from the phone app and from a phone's browser, never from a
        // computer: neither a session signed in on one, nor a request sent from one.
        if ($request->attributes->get('device') === 'computer' || UserAgent::isComputer($request->userAgent(), UserAgent::touch($request))) {
            throw new ApiException('USE_YOUR_PHONE', 'Check in and out from your phone. It cannot be done on a computer.', 403);
        }
        if (! $request->attributes->get('phone_verified') && app(PhoneCheck::class)->required($request->user())) {
            // Check-ins only count from a session that confirmed the person's own number.
            throw new ApiException('PHONE_CHECK_REQUIRED', 'Sign in again so we can confirm your phone number.', 403);
        }
        $punch = $this->attendance->punch($request->user(), $data, $request->ip(), $request->file('selfie') ?? $data['selfie_key'] ?? null);

        return response()->json([
            'punch' => [
                'id' => $punch->id,
                'type' => $punch->type->value,
                'at' => $punch->punched_at->toIso8601String(),
                'status' => $punch->status,
                'offset_minutes' => $punch->offset_minutes,
                'session' => $punch->timetable?->name,
                'location' => $punch->location?->name,
                'verified_by' => $punch->verified_by,
            ],
            'today' => $this->attendance->today($request->user()),
        ], 201);
    }

    /**
     * Day-by-day history for a month ("Check info").
     */
    public function history(Request $request, ReportService $reports, TenantSettings $settings): JsonResponse
    {
        $month = CarbonImmutable::parse($request->input('month', now($settings->timezone())->format('Y-m')).'-01', $settings->timezone());
        $user = $request->user();
        $days = $reports->days(collect([$user]), $month->startOfMonth(), $month->endOfMonth()->startOfDay())[$user->id];
        $summary = $reports->monthly(collect([$user]), $month)[0];

        return response()->json(['data' => array_values($days), 'summary' => $summary]);
    }

    /**
     * "My calendar": working days, weekends, holidays and days off for a month.
     */
    public function calendar(Request $request, WorkCalendar $calendar, TenantSettings $settings): JsonResponse
    {
        $month = CarbonImmutable::parse($request->input('month', now($settings->timezone())->format('Y-m')).'-01', $settings->timezone());
        $user = $request->user();
        $days = [];
        foreach (CarbonPeriod::create($month->startOfMonth()->toDateString(), $month->endOfMonth()->toDateString()) as $date) {
            $d = $calendar->day($user, CarbonImmutable::instance($date));
            $days[] = [
                'date' => $d['date'], 'working' => $d['working'], 'reason' => $d['reason'], 'holiday' => $d['holiday'],
                'shift' => $d['shift'] ? ['name' => $d['shift']->name, 'sessions' => $d['shift']->timetables->map(fn ($t) => ['name' => $t->name, 'start' => substr($t->start_time, 0, 5), 'end' => substr($t->end_time, 0, 5)])] : null,
            ];
        }

        return response()->json(['data' => $days]);
    }
}
