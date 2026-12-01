<?php

namespace App\Services;

use App\Enums\CheckinVerification;
use App\Enums\WorkMode;
use App\Exceptions\ApiException;
use App\Models\Location;
use App\Models\User;
use App\Services\Geo\Geofence;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\IpUtils;

/**
 * Decides whether a punch is made from an allowed place.
 *
 * Office mode: GPS inside a site, office IP, both, either, or the site's QR
 * poster — as chosen in the company's check-in settings. Remote and field mode:
 * any place, but the GPS reading must be genuine (not mocked) and accurate.
 */
class LocationVerifier
{
    /** Readings older than this cannot be replayed. */
    private const MAX_FIX_AGE_MS = 120_000;

    public function __construct(private TenantSettings $settings) {}

    /**
     * @param  array{latitude?: ?float, longitude?: ?float, accuracy?: ?float, mocked?: ?bool, timestamp?: ?int}|null  $fix
     * @return array{location: ?Location, distance: ?int, verified_by: string}
     */
    public function verify(User $user, WorkMode $mode, ?array $fix, ?string $ip, ?string $qr): array
    {
        $rules = $user->attendance_rules ?? [];
        $allowedModes = $rules['allowed_modes'] ?? $this->settings->get('allowed_modes');
        if (! in_array($mode->value, (array) $allowedModes, true)) {
            throw new ApiException('MODE_NOT_ALLOWED', 'You are not set up for :mode check-in. Contact HR.', 403, ['mode' => __($mode->value)]);
        }

        if (! empty($rules['location_exempt'])) {
            return ['location' => null, 'distance' => null, 'verified_by' => 'exempt'];
        }

        if ($mode !== WorkMode::Office) {
            $this->assertGenuineFix($fix);

            return ['location' => null, 'distance' => null, 'verified_by' => 'gps'];
        }

        $sites = $this->sitesFor($user);
        if ($sites->isEmpty()) {
            throw new ApiException('NO_ALLOWED_AREA', 'No check-in location is set up for you. Contact HR.');
        }

        return match ($this->settings->verification()) {
            CheckinVerification::Gps => $this->byGps($sites, $fix),
            CheckinVerification::Ip => $this->byIp($sites, $ip) ?? throw $this->ipError(),
            CheckinVerification::GpsOrIp => $this->byIp($sites, $ip) ?? $this->byGps($sites, $fix),
            CheckinVerification::GpsAndIp => $this->byBoth($sites, $fix, $ip),
            CheckinVerification::Qr => $this->byQr($sites, $qr, $fix),
        };
    }

    /**
     * Sites a person may use: their own list, else their department's, else every active site.
     *
     * @return Collection<int, Location>
     */
    public function sitesFor(User $user): Collection
    {
        $own = $user->locations()->where('active', true)->get();
        if ($own->isNotEmpty()) {
            return $own;
        }
        $department = $user->department?->locations()->where('active', true)->get();
        if ($department !== null && $department->isNotEmpty()) {
            return $department;
        }

        return Location::query()->where('active', true)->orderBy('id')->get();
    }

    /**
     * @param  Collection<int, Location>  $sites
     * @param  array<string, mixed>|null  $fix
     * @return array{location: Location, distance: int, verified_by: string}
     */
    private function byGps(Collection $sites, ?array $fix): array
    {
        $this->assertGenuineFix($fix);
        $best = null;
        foreach ($sites->filter(fn (Location $l) => $l->latitude !== null || $l->kind === 'polygon') as $site) {
            $m = Geofence::measure($site, (float) $fix['latitude'], (float) $fix['longitude']);
            if ($m['inside'] && ($best === null || ! $best['inside'] || $m['distance_to_center'] < $best['distance_to_center'])) {
                $best = $m + ['site' => $site];
            } elseif (! $m['inside'] && ($best === null || (! $best['inside'] && $m['distance_to_edge'] < $best['distance_to_edge']))) {
                $best = $m + ['site' => $site];
            }
        }
        if ($best === null) {
            throw new ApiException('NO_ALLOWED_AREA', 'No GPS check-in area is set up. Contact HR.');
        }
        if (! $best['inside']) {
            $away = (int) round($best['distance_to_edge']);
            throw new ApiException('OUTSIDE_AREA', 'You are :distance m outside :site. Move closer to clock in.', 422, ['distance' => $away, 'site' => $best['site']->name]);
        }

        return ['location' => $best['site'], 'distance' => (int) round($best['distance_to_center']), 'verified_by' => 'gps'];
    }

    /**
     * @param  Collection<int, Location>  $sites
     * @return array{location: Location, distance: null, verified_by: string}|null
     */
    private function byIp(Collection $sites, ?string $ip): ?array
    {
        if ($ip === null) {
            return null;
        }
        foreach ($sites as $site) {
            $ranges = array_values(array_filter((array) $site->ip_ranges));
            if ($ranges !== [] && IpUtils::checkIp($ip, $ranges)) {
                return ['location' => $site, 'distance' => null, 'verified_by' => 'ip'];
            }
        }

        return null;
    }

    /**
     * @param  Collection<int, Location>  $sites
     * @param  array<string, mixed>|null  $fix
     * @return array{location: Location, distance: int, verified_by: string}
     */
    private function byBoth(Collection $sites, ?array $fix, ?string $ip): array
    {
        $gps = $this->byGps($sites, $fix);
        $network = $this->byIp(collect([$gps['location']]), $ip);
        if ($network === null) {
            throw $this->ipError();
        }

        return ['location' => $gps['location'], 'distance' => $gps['distance'], 'verified_by' => 'gps+ip'];
    }

    /**
     * @param  Collection<int, Location>  $sites
     * @param  array<string, mixed>|null  $fix
     * @return array{location: Location, distance: ?int, verified_by: string}
     */
    private function byQr(Collection $sites, ?string $qr, ?array $fix): array
    {
        if ($qr === null || $qr === '') {
            throw new ApiException('QR_REQUIRED', 'Scan the QR code at the entrance to clock in.');
        }
        $site = $sites->first(fn (Location $l) => $l->qrPayload() !== null && hash_equals($l->qrPayload(), $qr));
        if ($site === null) {
            throw new ApiException('QR_INVALID', 'This QR code is not valid for your workplace.');
        }
        $distance = null;
        if (isset($fix['latitude'], $fix['longitude']) && $site->latitude !== null) {
            $distance = (int) round(Geofence::measure($site, (float) $fix['latitude'], (float) $fix['longitude'])['distance_to_center']);
        }

        return ['location' => $site, 'distance' => $distance, 'verified_by' => 'qr'];
    }

    /**
     * @param  array<string, mixed>|null  $fix
     */
    private function assertGenuineFix(?array $fix): void
    {
        if (! isset($fix['latitude'], $fix['longitude'])) {
            throw new ApiException('LOCATION_REQUIRED', 'Turn on location so we can confirm where you are.');
        }
        if (! empty($fix['mocked'])) {
            throw new ApiException('MOCK_LOCATION', 'A simulated location was detected. Turn off mock-location apps.');
        }
        $accuracy = $fix['accuracy'] ?? null;
        if ($accuracy === null || $accuracy > $this->settings->maxGpsAccuracy()) {
            throw new ApiException('LOW_ACCURACY', 'GPS signal is too weak. Step outside or near a window and try again.');
        }
        $timestamp = $fix['timestamp'] ?? null;
        if ($timestamp !== null && abs(now()->getTimestampMs() - (int) $timestamp) > self::MAX_FIX_AGE_MS) {
            throw new ApiException('STALE_LOCATION', 'That location reading is too old. Refresh and try again.');
        }
    }

    private function ipError(): ApiException
    {
        return new ApiException('IP_NOT_ALLOWED', 'Connect to the office Wi-Fi to clock in.');
    }
}
