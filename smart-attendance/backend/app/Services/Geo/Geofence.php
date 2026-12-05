<?php

namespace App\Services\Geo;

use App\Models\Location;

/**
 * Distance and point-in-area maths for check-in sites (circle or polygon).
 */
class Geofence
{
    private const EARTH_RADIUS_M = 6371008.8;

    public static function distance(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $h = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;

        return 2 * self::EARTH_RADIUS_M * asin(min(1, sqrt($h)));
    }

    /**
     * @return array{inside: bool, distance_to_center: float, distance_to_edge: float}
     */
    public static function measure(Location $location, float $lat, float $lng): array
    {
        if ($location->kind === 'polygon' && is_array($location->polygon) && count($location->polygon) >= 3) {
            $points = array_map(fn ($p) => self::project($lat, $lng, (float) $p['latitude'], (float) $p['longitude']), $location->polygon);
            $center = self::centroid($location->polygon);

            return [
                'inside' => self::pointInPolygon($points),
                'distance_to_center' => self::distance($lat, $lng, $center[0], $center[1]),
                'distance_to_edge' => self::distanceToEdge($points),
            ];
        }

        $d = self::distance($lat, $lng, (float) $location->latitude, (float) $location->longitude);

        return [
            'inside' => $d <= $location->radius_meters,
            'distance_to_center' => $d,
            'distance_to_edge' => abs($location->radius_meters - $d),
        ];
    }

    /**
     * Projects a vertex to metres on a plane centred on the test point (which becomes 0,0).
     *
     * @return array{0: float, 1: float}
     */
    private static function project(float $originLat, float $originLng, float $lat, float $lng): array
    {
        $mPerDegLat = M_PI * self::EARTH_RADIUS_M / 180;

        return [($lng - $originLng) * $mPerDegLat * cos(deg2rad($originLat)), ($lat - $originLat) * $mPerDegLat];
    }

    /**
     * @param  list<array{0: float, 1: float}>  $pts
     */
    private static function pointInPolygon(array $pts): bool
    {
        $inside = false;
        $n = count($pts);
        for ($i = 0, $j = $n - 1; $i < $n; $j = $i++) {
            [$xi, $yi] = $pts[$i];
            [$xj, $yj] = $pts[$j];
            if ((($yi > 0) !== ($yj > 0)) && (0 < ($xj - $xi) * (0 - $yi) / ($yj - $yi) + $xi)) {
                $inside = ! $inside;
            }
        }

        return $inside;
    }

    /**
     * @param  list<array{0: float, 1: float}>  $pts
     */
    private static function distanceToEdge(array $pts): float
    {
        $best = INF;
        $n = count($pts);
        for ($i = 0; $i < $n; $i++) {
            [$ax, $ay] = $pts[$i];
            [$bx, $by] = $pts[($i + 1) % $n];
            $dx = $bx - $ax;
            $dy = $by - $ay;
            $len = $dx * $dx + $dy * $dy;
            $t = $len === 0.0 ? 0 : max(0, min(1, -($ax * $dx + $ay * $dy) / $len));
            $best = min($best, hypot($ax + $t * $dx, $ay + $t * $dy));
        }

        return $best;
    }

    /**
     * @param  list<array{latitude: float, longitude: float}>  $polygon
     * @return array{0: float, 1: float}
     */
    private static function centroid(array $polygon): array
    {
        $n = count($polygon);

        return [
            array_sum(array_column($polygon, 'latitude')) / $n,
            array_sum(array_column($polygon, 'longitude')) / $n,
        ];
    }
}
