<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\LeaveApproval;
use App\Enums\Permission;
use App\Enums\RequestStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Api\V1\Tenant\Concerns\ListsRequests;
use App\Http\Controllers\Controller;
use App\Models\LeaveBalance;
use App\Models\LeaveBalanceTransaction;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Services\ApprovalWorkflow;
use App\Services\AuditTrail;
use App\Services\FileStore;
use App\Services\LeaveLedger;
use App\Services\LeaveService;
use App\Services\TenantSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * Leave: types (admin), balances, requests and approvals.
 */
class LeaveController extends Controller
{
    use ListsRequests;

    public function __construct(private LeaveService $leave) {}

    public function types(): JsonResponse
    {
        return response()->json(['data' => LeaveType::query()->orderBy('position')->get()]);
    }

    public function storeType(Request $request): JsonResponse
    {
        $type = LeaveType::query()->create($this->validatedType($request));
        $this->leave->rollover();

        return response()->json(['data' => $type], 201);
    }

    /**
     * Changing days_per_year applies to the current and future periods; past
     * periods keep their own entitlement.
     */
    public function updateType(Request $request, LeaveType $type, LeaveLedger $ledger): JsonResponse
    {
        $type->update($this->validatedType($request, $type));
        if ($request->has('days_per_year')) {
            $reason = "{$type->name}: {$type->days_per_year} days per year";
            LeaveBalance::query()->where('leave_type_id', $type->id)->whereDate('period_end', '>=', now()->toDateString())->orderBy('id')
                ->each(fn (LeaveBalance $b) => $ledger->adjust($b, (float) $type->days_per_year, $request->user(), $reason, 'policy'));
        }

        return response()->json(['data' => $type]);
    }

    /**
     * "Balance ring" data for the signed-in person or someone they manage.
     */
    public function balances(Request $request): JsonResponse
    {
        $actor = $request->user();
        $user = $request->integer('user_id') ? User::query()->findOrFail($request->integer('user_id')) : $actor;
        abort_unless($user->is($actor) || $actor->manages($user), 403);

        return response()->json(['data' => $this->leave->summary($user)]);
    }

    /**
     * HR adjusts an entitlement (e.g. carry-over or a special grant).
     */
    public function adjustBalance(Request $request, LeaveBalance $balance, LeaveLedger $ledger, AuditTrail $audit): JsonResponse
    {
        $data = $request->validate([
            'entitled_days' => ['required', 'numeric', 'min:0', 'max:366'],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        $before = (float) $balance->entitled_days;
        $entry = $ledger->adjust($balance, (float) $data['entitled_days'], $request->user(), $data['reason']);
        if ($entry !== null) {
            $balance->loadMissing('user:id,name,employee_code', 'leaveType:id,name');
            $audit->record('leave_balance.adjusted', $balance, ['entitled_days' => $before], ['entitled_days' => (float) $balance->entitled_days, 'reason' => $data['reason']],
                "{$balance->user?->name} · {$balance->leaveType?->name} {$balance->period_start->toDateString()}");
        }

        return response()->json(['data' => $balance->fresh()]);
    }

    /**
     * Every change to one balance, oldest first, with what was left after each.
     */
    public function balanceHistory(Request $request, LeaveBalance $balance): JsonResponse
    {
        $actor = $request->user();
        $owner = User::query()->withTrashed()->findOrFail($balance->user_id);
        abort_unless($owner->is($actor) || $actor->manages($owner) || $actor->hasPermission(Permission::LeaveManage), 403);

        $left = 0.0;
        $rows = LeaveBalanceTransaction::query()->with(['actor:id,name', 'leaveRequest:id,start_date,end_date,part,days'])
            ->where('leave_balance_id', $balance->id)->orderBy('id')->get()
            ->map(function (LeaveBalanceTransaction $t) use (&$left) {
                $left = round($left + $t->days, 2);

                return [
                    'id' => $t->id,
                    'at' => $t->created_at?->toIso8601String(),
                    'kind' => $t->kind,
                    'days' => $t->days,
                    'remaining_after' => $left,
                    'reason' => $t->reason,
                    'actor' => $t->actor ? ['id' => $t->actor->id, 'name' => $t->actor->name] : null,
                    'request' => $t->leaveRequest ? [
                        'id' => $t->leaveRequest->id, 'start_date' => $t->leaveRequest->start_date->toDateString(),
                        'end_date' => $t->leaveRequest->end_date->toDateString(), 'part' => $t->leaveRequest->part,
                    ] : null,
                ];
            });
        $balance->loadMissing('leaveType:id,name,code,color');

        return response()->json([
            'data' => [
                'id' => $balance->id,
                'leave_type' => $balance->leaveType ? ['id' => $balance->leaveType->id, 'name' => $balance->leaveType->name, 'color' => $balance->leaveType->color] : null,
                'period_start' => $balance->period_start->toDateString(),
                'period_end' => $balance->period_end->toDateString(),
                'entitled' => (float) $balance->entitled_days,
                'used' => (float) $balance->used_days,
                'transactions' => $rows->values(),
            ],
        ]);
    }

    /**
     * Who will approve — shown on the request form ("Approval By").
     */
    public function approver(Request $request, ApprovalWorkflow $approvals, TenantSettings $settings): JsonResponse
    {
        $route = $settings->leaveApproval();
        $approver = $route === LeaveApproval::Hr ? null : $approvals->approverFor($request->user());

        // `route`: head, head_then_hr or hr, so the form can say who decides.
        return response()->json([
            'data' => $approver ? ['id' => $approver->id, 'name' => $approver->name, 'position' => $approver->position] : null,
            'route' => $route->value,
        ]);
    }

    /**
     * Colleagues who can be chosen as a substitute: everyone active except the
     * requester, people from their own unit first.
     */
    public function substitutes(Request $request): JsonResponse
    {
        $me = $request->user();
        $people = User::query()->active()->whereKeyNot($me->id)->with('department:id,name')
            ->orderByRaw('case when department_id = ? then 0 else 1 end', [(int) $me->department_id])->orderBy('name')
            ->get(['id', 'name', 'employee_code', 'position', 'department_id']);

        return response()->json(['data' => $people->map(fn (User $u) => [
            'id' => $u->id, 'name' => $u->name, 'employee_code' => $u->employee_code, 'position' => $u->position,
            'department' => $u->department?->name, 'same_unit' => $me->department_id !== null && $u->department_id === $me->department_id,
        ])->values()]);
    }

    public function index(Request $request): JsonResponse
    {
        $scope = $request->string('scope')->toString();
        $base = LeaveRequest::query()->with(['leaveType:id,name,code,color', 'headApprover:id,name', 'substitute:id,name']);
        $query = $scope === 'cover'
            // Requests where I was asked to be the substitute.
            ? $base->where('substitute_id', $request->user()->id)
                ->when($request->string('status')->toString(), fn ($q, $s) => $q->whereIn('status', explode(',', $s)))
                ->with(['user:id,name,employee_code,department_id,position', 'approver:id,name', 'decider:id,name'])->latest('id')
            : $this->scoped($base, $request)
                // Waiting for the substitute: nobody's to decide yet. Waiting for HR: not the unit head's.
                ->when($scope === 'approvals', fn ($q) => $q->where(fn ($w) => $w->whereNull('stage')->orWhere('stage', '!=', 'substitute')))
                ->when($scope === 'approvals' && ! $request->user()->isAdmin(), fn ($q) => $q->where(fn ($w) => $w->whereNull('stage')->orWhere('stage', '!=', 'hr')));
        $page = $query->paginate(min(100, $request->integer('per_page', 30)));

        return response()->json([
            'data' => collect($page->items())->map(fn (LeaveRequest $r) => $this->present($r)),
            'meta' => ['total' => $page->total(), 'current_page' => $page->currentPage(), 'last_page' => $page->lastPage()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'leave_type_id' => ['required', 'integer', Rule::exists('tenant.leave_types', 'id')],
            'start_date' => ['required', 'date'],
            'end_date' => ['required', 'date'],
            'part' => ['nullable', Rule::in(['full', 'am', 'pm', 'time'])],
            'start_time' => ['nullable', 'required_if:part,time', 'date_format:H:i'],
            'end_time' => ['nullable', 'required_if:part,time', 'date_format:H:i'],
            'reason' => ['required', 'string', 'max:1000'],
            'attachment' => ['nullable', 'file', 'mimes:jpg,jpeg,png,heic,webp,pdf', 'max:8192'],
            'attachment_key' => ['nullable', 'string', 'max:255'],
            'substitute_id' => ['nullable', 'integer'],
        ]);
        $leave = $this->leave->submit($request->user(), $data, $request->file('attachment') ?? $data['attachment_key'] ?? null);

        return response()->json(['data' => $this->present($leave->load('leaveType', 'user', 'approver', 'decider', 'headApprover', 'substitute'))], 201);
    }

    public function approve(Request $request, LeaveRequest $leave): JsonResponse
    {
        return $this->decide($request, $leave, true);
    }

    public function reject(Request $request, LeaveRequest $leave): JsonResponse
    {
        return $this->decide($request, $leave, false);
    }

    public function acceptCover(Request $request, LeaveRequest $leave): JsonResponse
    {
        return $this->answerCover($request, $leave, true);
    }

    public function declineCover(Request $request, LeaveRequest $leave): JsonResponse
    {
        return $this->answerCover($request, $leave, false);
    }

    /**
     * The requester picks another substitute, or sends it on without one (`substitute_id: null`).
     */
    public function changeSubstitute(Request $request, LeaveRequest $leave): JsonResponse
    {
        $data = $request->validate(['substitute_id' => ['present', 'nullable', 'integer']]);
        $this->leave->changeSubstitute($leave, $request->user(), $data['substitute_id'] ?? null);

        return response()->json(['data' => $this->present($leave->refresh()->load('leaveType', 'user', 'approver', 'decider', 'headApprover', 'substitute'))]);
    }

    private function answerCover(Request $request, LeaveRequest $leave, bool $accept): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:255']])['note'] ?? null;
        $this->leave->respondToCover($leave, $request->user(), $accept, $note);

        return response()->json(['data' => $this->present($leave->refresh()->load('leaveType', 'user', 'approver', 'decider', 'headApprover', 'substitute'))]);
    }

    public function cancel(Request $request, LeaveRequest $leave): JsonResponse
    {
        $this->leave->cancel($leave, $request->user());

        return response()->json(['data' => $this->present($leave->refresh()->load('leaveType', 'user', 'approver', 'decider', 'headApprover', 'substitute'))]);
    }

    public function attachment(Request $request, LeaveRequest $leave, FileStore $files): Response
    {
        $actor = $request->user();
        abort_unless($leave->user_id === $actor->id || $actor->manages($leave->user), 403);
        abort_if($leave->attachment_path === null, 404);

        return $files->serve($request, $leave->attachment_path);
    }

    private function decide(Request $request, LeaveRequest $leave, bool $approve): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:255']])['note'] ?? null;
        if (! $request->user()->hasPermission(Permission::RequestsApprove)) {
            throw new ApiException('FORBIDDEN', 'You cannot decide on requests.', 403);
        }
        $this->leave->decide($leave, $request->user(), $approve, $note);

        return response()->json(['data' => $this->present($leave->refresh()->load('leaveType', 'user', 'approver', 'decider', 'headApprover', 'substitute'))]);
    }

    /**
     * @return array<string, mixed>
     */
    private function present(LeaveRequest $r): array
    {
        return [
            'id' => $r->id,
            'type' => ['id' => $r->leaveType->id, 'name' => $r->leaveType->name, 'code' => $r->leaveType->code, 'color' => $r->leaveType->color],
            'start_date' => $r->start_date->toDateString(),
            'end_date' => $r->end_date->toDateString(),
            'part' => $r->part,
            'start_time' => $r->start_time ? substr($r->start_time, 0, 5) : null,
            'end_time' => $r->end_time ? substr($r->end_time, 0, 5) : null,
            'days' => $r->days,
            'reason' => $r->reason,
            'has_attachment' => $r->attachment_path !== null,
            'approval_route' => ($r->approval_route ?? LeaveApproval::Head)->value,
            // While pending: whose answer it waits for ("substitute", "head" or "hr").
            'waiting_for' => $r->status === RequestStatus::Pending ? match ($r->stage) {
                'substitute' => 'substitute',
                'hr' => 'hr',
                default => 'head',
            } : null,
            'substitute' => $r->substitute_id ? [
                'id' => $r->substitute_id,
                'name' => $r->substitute?->name,
                'status' => $r->substitute_status,
                'note' => $r->substitute_note,
                'at' => $r->substitute_responded_at?->toIso8601String(),
            ] : null,
            'head_approval' => $r->head_approved_by ? [
                'name' => $r->headApprover?->name,
                'at' => $r->head_approved_at?->toIso8601String(),
                'note' => $r->head_note,
            ] : null,
        ] + $this->people($r);
    }

    /**
     * @return array<string, mixed>
     */
    private function validatedType(Request $request, ?LeaveType $type = null): array
    {
        $req = $type ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$req, 'string', 'max:100'],
            'code' => [$req, 'string', 'max:40', Rule::unique('tenant.leave_types', 'code')->ignore($type?->id)],
            'days_per_year' => [$req, 'numeric', 'min:0', 'max:366'],
            'is_paid' => ['sometimes', 'boolean'],
            'requires_attachment' => ['sometimes', 'boolean'],
            'min_service_months' => ['sometimes', 'integer', 'min:0', 'max:600'],
            'color' => ['sometimes', 'string', 'max:9'],
            'active' => ['sometimes', 'boolean'],
            'position' => ['sometimes', 'integer', 'min:0'],
        ]);
    }
}
