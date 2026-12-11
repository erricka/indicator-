<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Exceptions\ApiException;
use App\Exceptions\HolidaysNotPublished;
use App\Http\Controllers\Controller;
use App\Models\Holiday;
use App\Services\AuditTrail;
use App\Services\HolidayImporter;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * Public (government) and company holidays — never counted as working days.
 */
class HolidayController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $year = $request->integer('year', (int) now()->year);

        return response()->json(['data' => Holiday::query()->whereYear('date', $year)->orderBy('date')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);

        return response()->json(['data' => Holiday::query()->create($data + ['source' => 'manual'])], 201);
    }

    public function update(Request $request, Holiday $holiday): JsonResponse
    {
        $holiday->update($this->validated($request, true));

        return response()->json(['data' => $holiday]);
    }

    public function destroy(Holiday $holiday): JsonResponse
    {
        $holiday->delete();

        return response()->json(null, 204);
    }

    /**
     * Imports the government's public holidays for a year (country from the company profile).
     */
    public function import(Request $request, HolidayImporter $importer, TenantManager $tenancy, AuditTrail $audit, TenantSettings $settings): JsonResponse
    {
        $data = $request->validate(['year' => ['required', 'integer', 'min:2000', 'max:2100'], 'country_code' => ['nullable', 'string', 'size:2']]);
        $country = $data['country_code'] ?? $tenancy->tenant()->country_code;
        try {
            // One log entry for the whole import rather than one per holiday.
            $count = $audit->quietly(fn () => $importer->import($country, $data['year']));
        } catch (HolidaysNotPublished) {
            throw new ApiException('NOT_PUBLISHED', 'The :year public holidays are not published yet. They are added automatically once they are.', 422, ['year' => $data['year']]);
        } catch (Throwable $e) {
            throw new ApiException('IMPORT_FAILED', 'Public holidays could not be downloaded right now. Add them manually or try again later.', 502);
        }
        $audit->quietly(fn () => $settings->put(['holidays_imported_years' => array_values(array_unique([...array_map('intval', (array) $settings->get('holidays_imported_years')), (int) $data['year']]))]));
        $audit->record('holidays.imported', null, null, ['year' => $data['year'], 'country_code' => strtoupper($country), 'imported' => $count], (string) $data['year']);

        return response()->json(['imported' => $count, 'data' => Holiday::query()->whereYear('date', $data['year'])->orderBy('date')->get()]);
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'date' => [$req, 'date'],
            'name' => [$req, 'string', 'max:150'],
            'local_name' => ['nullable', 'string', 'max:150'],
            'type' => ['sometimes', 'in:public,company'],
            'active' => ['sometimes', 'boolean'],
        ]);
    }
}
