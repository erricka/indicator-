<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Location;
use App\Services\MapLinkResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\IpUtils;

/**
 * Check-in sites (branches): GPS area, office IP ranges and QR poster.
 */
class LocationController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['data' => Location::query()->orderBy('name')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $location = Location::query()->create($this->validated($request) + ['qr_secret' => Str::random(40)]);

        return response()->json(['data' => $location], 201);
    }

    public function update(Request $request, Location $location): JsonResponse
    {
        $location->update($this->validated($request, true));

        return response()->json(['data' => $location]);
    }

    public function destroy(Location $location): JsonResponse
    {
        $location->delete();

        return response()->json(null, 204);
    }

    /**
     * The QR poster text for the entrance. `?rotate=1` issues a new code and
     * invalidates printed copies.
     */
    /**
     * Coordinates (and place name) from a Google Maps link, to fill in the site form.
     */
    public function mapLink(Request $request, MapLinkResolver $maps): JsonResponse
    {
        $data = $request->validate(['url' => ['required', 'string', 'max:2000']]);

        return response()->json(['data' => $maps->resolve($data['url'])]);
    }

    public function qr(Request $request, Location $location): JsonResponse
    {
        if ($request->boolean('rotate') || $location->qr_secret === null) {
            $location->forceFill(['qr_secret' => Str::random(40)])->save();
        }

        return response()->json(['payload' => $location->qrPayload(), 'location' => ['id' => $location->id, 'name' => $location->name]]);
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';
        $data = $request->validate([
            'name' => [$req, 'string', 'max:150'],
            'code' => ['nullable', 'string', 'max:20'],
            'address' => ['nullable', 'string', 'max:255'],
            'kind' => ['sometimes', 'in:circle,polygon'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'radius_meters' => ['sometimes', 'integer', 'min:20', 'max:5000'],
            'polygon' => ['nullable', 'array', 'min:3'],
            'polygon.*.latitude' => ['required_with:polygon', 'numeric', 'between:-90,90'],
            'polygon.*.longitude' => ['required_with:polygon', 'numeric', 'between:-180,180'],
            'ip_ranges' => ['sometimes', 'array'],
            'ip_ranges.*' => ['string', 'max:64', function (string $attr, mixed $value, \Closure $fail) {
                if (! IpUtils::checkIp('127.0.0.1', [$value]) && ! filter_var(explode('/', (string) $value)[0], FILTER_VALIDATE_IP)) {
                    $fail('Use an IP address or CIDR range, e.g. 203.0.113.10 or 203.0.113.0/24.');
                }
            }],
            'active' => ['sometimes', 'boolean'],
        ]);

        return $data;
    }
}
