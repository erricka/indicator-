<?php

namespace App\Http\Controllers\Api\V1\Central;

use App\Http\Controllers\Controller;
use App\Models\PlatformAuditEntry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What platform owners did to companies.
 */
class PlatformAuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'tenant_id' => ['nullable', 'uuid'], 'action' => ['nullable', 'string', 'max:60'],
            'from' => ['nullable', 'date'], 'to' => ['nullable', 'date'], 'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        // Sub-admins see what happened to their own companies only.
        $scope = $request->user()->tenantIds();
        $page = PlatformAuditEntry::query()
            ->when($scope !== null, fn ($q) => $q->whereIn('tenant_id', $scope))
            ->when($request->string('tenant_id')->toString(), fn ($q, $id) => $q->where('tenant_id', $id))
            ->when($request->string('action')->toString(), fn ($q, $action) => $q->where('action', 'like', addcslashes($action, '%_').'%'))
            ->when($request->date('from'), fn ($q, $d) => $q->where('created_at', '>=', $d->startOfDay()->utc()))
            ->when($request->date('to'), fn ($q, $d) => $q->where('created_at', '<', $d->addDay()->startOfDay()->utc()))
            ->orderByDesc('id')
            ->paginate(min(100, $request->integer('per_page', 50)));

        return response()->json([
            'data' => collect($page->items())->map(fn (PlatformAuditEntry $e) => [
                'id' => $e->id,
                'at' => $e->created_at?->toIso8601String(),
                'actor' => $e->actor_id !== null ? ['id' => $e->actor_id, 'name' => $e->actor_name] : null,
                'tenant_id' => $e->tenant_id,
                'action' => $e->action,
                'subject' => $e->subject_type !== null ? ['type' => $e->subject_type, 'id' => $e->subject_id, 'label' => $e->subject_label] : null,
                'before' => $e->before,
                'after' => $e->after,
                'ip' => $e->ip,
            ])->values(),
            'meta' => ['total' => $page->total(), 'current_page' => $page->currentPage(), 'last_page' => $page->lastPage()],
        ]);
    }
}
