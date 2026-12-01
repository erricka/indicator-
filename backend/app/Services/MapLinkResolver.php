<?php

namespace App\Services;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Http;

/**
 * Turns a Google Maps link (as copied from the Maps app's Share button) into
 * coordinates, so admins can set up a work site by pasting the link.
 *
 * Short links (maps.app.goo.gl) are followed, but only to Google Maps
 * addresses over https, at most three hops: the server never fetches anything else.
 */
class MapLinkResolver
{
    private const MAX_HOPS = 3;

    /**
     * @return array{latitude: float, longitude: float, name: ?string}
     */
    public function resolve(string $url): array
    {
        $url = trim($url);
        for ($hop = 0; $hop <= self::MAX_HOPS; $hop++) {
            if (! $this->isGoogleMaps($url)) {
                throw new ApiException('NOT_A_MAP_LINK', 'Paste a Google Maps link, e.g. from Share → Copy link.');
            }
            $found = $this->parse($url);
            if ($found !== null) {
                return $found;
            }
            if (! $this->isShortLink($url) || $hop === self::MAX_HOPS) {
                break;
            }
            $response = Http::timeout(5)->withoutRedirecting()->withHeaders(['User-Agent' => 'Mozilla/5.0'])->get($url);
            $next = $response->header('Location');
            if (! $response->redirect() || $next === '') {
                break;
            }
            $url = $next;
        }

        throw new ApiException('NO_COORDINATES', 'That link has no map position. Open the place in Google Maps, tap Share and copy the link again.');
    }

    /**
     * Coordinates and place name from a full Google Maps address. The place's
     * own pin (!3d…!4d…) wins over the map's centre (@lat,lng).
     *
     * @return array{latitude: float, longitude: float, name: ?string}|null
     */
    public function parse(string $url): ?array
    {
        $decoded = rawurldecode($url);
        $patterns = [
            '/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/',
            '/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/',
            '/[?&](?:q|query|ll|destination)=(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/',
        ];
        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $decoded, $m)) {
                $lat = (float) $m[1];
                $lng = (float) $m[2];
                if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
                    continue;
                }
                $name = preg_match('#/maps/place/([^/@?]+)#', $url, $p) ? trim(urldecode(str_replace('+', ' ', $p[1]))) : null;

                return ['latitude' => round($lat, 7), 'longitude' => round($lng, 7), 'name' => $name !== '' && ! preg_match('/^-?\d+(\.\d+)?,/', (string) $name) ? $name : null];
            }
        }

        return null;
    }

    private function isGoogleMaps(string $url): bool
    {
        $parts = parse_url($url);
        if (($parts['scheme'] ?? '') !== 'https' || ! isset($parts['host'])) {
            return false;
        }
        $host = strtolower($parts['host']);
        $path = $parts['path'] ?? '';

        return $this->isShortLink($url)
            || preg_match('/^maps\.google\.[a-z.]{2,8}$/', $host) === 1
            || (preg_match('/^(www\.)?google\.[a-z.]{2,8}$/', $host) === 1 && str_starts_with($path, '/maps'));
    }

    private function isShortLink(string $url): bool
    {
        $parts = parse_url($url);
        $host = strtolower($parts['host'] ?? '');

        return ($parts['scheme'] ?? '') === 'https'
            && ($host === 'maps.app.goo.gl' || ($host === 'goo.gl' && str_starts_with($parts['path'] ?? '', '/maps')));
    }
}
