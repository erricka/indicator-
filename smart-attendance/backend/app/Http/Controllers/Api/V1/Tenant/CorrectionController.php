<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Enums\Permission;
use App\Exceptions\ApiException;
use App\Http\Controllers\Api\V1\Tenant\Concerns\ListsRequests;
use App\Http\Controllers\Controller;
use App\Models\AttendanceCorrection;
use App\Models\CorrectionType;
use App\Services\ApprovalWorkflow;
use App\Services\CorrectionService;
use App\Services\FileStore;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

/**
 * Missed attendance ("I forgot to punch"): staff apply with a reason and an
 * optional photo; the department head approves or rejects.
 */
class CorrectionController extends Controller
{
    use ListsRequests;

    public function __construct(private CorrectionService $corrections) {}

    public function types(): JsonResponse
    {
        return response()->json(['data' => CorrectionType::query()->orderBy('id')->get()]);
    }

    public function storeType(Request $request): JsonResponse
    {
        return response()->json(['data' => CorrectionType::query()->create($this->validatedType($request))], 201);
    }

    public function updateType(Request $request, CorrectionType $type): JsonResponse
    {
        $type->update($this->validatedType($request, $type));

        return response()->json(['data' => $type]);
    }

    public function index(Request $request): JsonResponse
    {
        $page = $this->scoped(AttendanceCorrection::query()->with(['correctionType:id,name,code', 'timetable:id,name']), $request)
            ->paginate(min(100, $request->integer('per_page', 30)));

        return response()->json([
            'data' => collect($page->items())->map(fn (AttendanceCorrection $c) => $this->present($c)),
            'meta' => ['total' => $page->total(), 'current_page' => $page->currentPage(), 'last_page' => $page->lastPage()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'work_date' => ['required', 'date'],
            'timetable_id' => ['nullable', 'integer', Rule::exists('tenant.timetables', 'id')],
            'punch_type' => ['required', Rule::in(['in', 'out'])],
            'requested_time' => ['required', 'date_format:H:i'],
            'correction_type_id' => ['nullable', 'integer', Rule::exists('tenant.correction_types', 'id')],
            'reason' => ['required', 'string', 'max:1000'],
            'photo' => ['nullable', 'file', 'mimes:jpg,jpeg,png,heic,webp,pdf', 'max:8192'],
            'photo_key' => ['nullable', 'string', 'max:255'],
        ]);
        $correction = $this->corrections->submit($request->user(), $data, $request->file('photo') ?? $data['photo_key'] ?? null);

        return response()->json(['data' => $this->present($correction->load('user', 'approver', 'decider', 'correctionType', 'timetable'))], 201);
    }

    public function approve(Request $request, AttendanceCorrection $correction): JsonResponse
    {
        return $this->decide($request, $correction, true);
    }

    public function reject(Request $request, AttendanceCorrection $correction): JsonResponse
    {
        return $this->decide($request, $correction, false);
    }

    public function cancel(Request $request, AttendanceCorrection $correction, ApprovalWorkflow $approvals): JsonResponse
    {
        $approvals->cancel($correction, $request->user());

        return response()->json(['data' => $this->present($correction->refresh()->load('user', 'approver', 'decider', 'correctionType', 'timetable'))]);
    }

    public function attachment(Request $request, AttendanceCorrection $correction, FileStore $files): Response
    {
        $actor = $request->user();
        abort_unless($correction->user_id === $actor->id || $actor->manages($correction->user), 403);
        abort_if($correction->attachment_path === null, 404);

        return $files->serve($request, $correction->attachment_path);
    }

    private function decide(Request $request, AttendanceCorrection $correction, bool $approve): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:255']])['note'] ?? null;
        if (! $request->user()->hasPermission(Permission::RequestsApprove)) {
            throw new ApiException('FORBIDDEN', 'You cannot decide on requests.', 403);
        }
        $this->corrections->decide($correction, $request->user(), $approve, $note);

        return response()->json(['data' => $this->present($correction->refresh()->load('user', 'approver', 'decider', 'correctionType', 'timetable'))]);
    }

    /**
     * @return array<string, mixed>
     */
    private function present(AttendanceCorrection $c): array
    {
        return [
            'id' => $c->id,
            'work_date' => $c->work_date->toDateString(),
            'session' => $c->timetable?->name,
            'timetable_id' => $c->timetable_id,
            'punch_type' => $c->punch_type->value,
            'requested_time' => substr((string) $c->requested_time, 0, 5),
            'type' => $c->correctionType ? ['id' => $c->correctionType->id, 'name' => $c->correctionType->name, 'code' => $c->correctionType->code] : null,
            'reason' => $c->reason,
            'has_attachment' => $c->attachment_path !== null,
            'punch_id' => $c->punch_id,
        ] + $this->people($c);
    }

    /**
     * @return array<string, mixed>
     */
    private function validatedType(Request $request, ?CorrectionType $type = null): array
    {
        $req = $type ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$req, 'string', 'max:100'],
            'code' => [$req, 'string', 'max:40', Rule::unique('tenant.correction_types', 'code')->ignore($type?->id)],
            'requires_attachment' => ['sometimes', 'boolean'],
            'active' => ['sometimes', 'boolean'],
        ]);
    }
}
