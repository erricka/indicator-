<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Permission;
use App\Exceptions\ApiException;
use App\Http\Controllers\Api\V1\Tenant\Concerns\ListsRequests;
use App\Http\Controllers\Controller;
use App\Models\OvertimeRequest;
use App\Services\ApprovalWorkflow;
use App\Services\OvertimeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Overtime (OT) requests and approvals.
 */
class OvertimeController extends Controller
{
    use ListsRequests;

    public function __construct(private OvertimeService $overtime) {}

    public function index(Request $request): JsonResponse
    {
        $page = $this->scoped(OvertimeRequest::query(), $request)->paginate(min(100, $request->integer('per_page', 30)));

        return response()->json([
            'data' => collect($page->items())->map(fn (OvertimeRequest $r) => $this->present($r)),
            'meta' => ['total' => $page->total(), 'current_page' => $page->currentPage(), 'last_page' => $page->lastPage()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'work_date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:1000'],
        ]);
        $ot = $this->overtime->submit($request->user(), $data);

        return response()->json(['data' => $this->present($ot->load('user', 'approver', 'decider'))], 201);
    }

    public function approve(Request $request, OvertimeRequest $overtime): JsonResponse
    {
        return $this->decide($request, $overtime, true);
    }

    public function reject(Request $request, OvertimeRequest $overtime): JsonResponse
    {
        return $this->decide($request, $overtime, false);
    }

    public function cancel(Request $request, OvertimeRequest $overtime, ApprovalWorkflow $approvals): JsonResponse
    {
        $approvals->cancel($overtime, $request->user());

        return response()->json(['data' => $this->present($overtime->refresh()->load('user', 'approver', 'decider'))]);
    }

    private function decide(Request $request, OvertimeRequest $overtime, bool $approve): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:255']])['note'] ?? null;
        if (! $request->user()->hasPermission(Permission::RequestsApprove)) {
            throw new ApiException('FORBIDDEN', 'You cannot decide on requests.', 403);
        }
        $this->overtime->decide($overtime, $request->user(), $approve, $note);

        return response()->json(['data' => $this->present($overtime->refresh()->load('user', 'approver', 'decider'))]);
    }

    /**
     * @return array<string, mixed>
     */
    private function present(OvertimeRequest $r): array
    {
        return [
            'id' => $r->id,
            'work_date' => $r->work_date->toDateString(),
            'start_time' => substr((string) $r->start_time, 0, 5),
            'end_time' => substr((string) $r->end_time, 0, 5),
            'minutes' => $r->minutes,
            'reason' => $r->reason,
        ] + $this->people($r);
    }
}
