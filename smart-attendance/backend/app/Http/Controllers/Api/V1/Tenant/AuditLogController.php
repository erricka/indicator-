<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\AuditEntry;
use App\Services\TenantSettings;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The company's audit log: who changed people, structure, schedules,
 * holidays, sites, settings, leave and missed-punch types, roster.
 */
class AuditLogController extends Controller
{
    public function index(Request $request, TenantSettings $settings): JsonResponse
    {
        $request->validate([
            'from' => ['nullable', 'date'], 'to' => ['nullable', 'date'], 'type' => ['nullable', 'string', 'max:40'],
            'action' => ['nullable', 'string', 'max:60'], 'actor_id' => ['nullable', 'integer'], 'subject_id' => ['nullable', 'string', 'max:64'],
            'search' => ['nullable', 'string', 'max:100'], 'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $tz = $settings->timezone();

        $page = AuditEntry::query()
            ->when($request->string('type')->toString(), fn ($q, $type) => $q->where('subject_type', $type))
            ->when($request->string('subject_id')->toString(), fn ($q, $id) => $q->where('subject_id', $id))
            ->when($request->string('action')->toString(), fn ($q, $action) => $q->where('action', 'like', addcslashes($action, '%_').'%'))
            ->when($request->integer('actor_id'), fn ($q, $id) => $q->where('actor_id', $id))
            ->when($request->date('from'), fn ($q, $d) => $q->where('created_at', '>=', CarbonImmutable::parse($d->toDateString(), $tz)->startOfDay()->utc()))
            ->when($request->date('to'), fn ($q, $d) => $q->where('created_at', '<', CarbonImmutable::parse($d->toDateString(), $tz)->addDay()->startOfDay()->utc()))
            ->when($request->string('search')->toString(), fn ($q, $s) => $q->where(fn ($w) => $w->where('subject_label', 'ilike', '%'.addcslashes($s, '%_').'%')->orWhere('actor_name', 'ilike', '%'.addcslashes($s, '%_').'%')))
            ->orderByDesc('id')
            ->paginate(min(100, $request->integer('per_page', 50)));

        return response()->json([
            'data' => collect($page->items())->map(fn (AuditEntry $e) => self::present($e))->values(),
            'meta' => ['total' => $page->total(), 'current_page' => $page->currentPage(), 'last_page' => $page->lastPage()],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public static function present(AuditEntry $e): array
    {
        return [
            'id' => $e->id,
            'at' => $e->created_at?->toIso8601String(),
            'actor' => $e->actor_id !== null ? ['id' => $e->actor_id, 'name' => $e->actor_name] : null,
            'action' => $e->action,
            'subject' => $e->subject_type !== null ? ['type' => $e->subject_type, 'id' => $e->subject_id, 'label' => $e->subject_label] : null,
            'before' => $e->before,
            'after' => $e->after,
            'ip' => $e->ip,
        ];
    }
}
