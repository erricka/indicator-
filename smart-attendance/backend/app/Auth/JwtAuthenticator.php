<?php

namespace App\Auth;

use App\Models\SuperAdmin;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantManager;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Resolves the caller from a Bearer JWT. For company users this also switches
 * the `tenant` connection to the company's database named in the token.
 */
class JwtAuthenticator
{
    public function __construct(private JwtService $jwt, private TenantManager $tenancy) {}

    public function authenticate(Request $request): SuperAdmin|User|null
    {
        $token = $request->bearerToken();
        if ($token === null || $token === '') {
            return null;
        }

        try {
            $claims = $this->jwt->decode($token);
        } catch (Throwable) {
            return null;
        }

        if (($claims->typ ?? null) === 'central') {
            // A switched-off owner portal user is signed out at once.
            return SuperAdmin::query()->where('status', SuperAdmin::STATUS_ACTIVE)->find($claims->sub);
        }

        if (($claims->typ ?? null) !== 'tenant' || ! isset($claims->tid)) {
            return null;
        }

        // Cache plain attributes: the cache store refuses to unserialize objects.
        $attributes = Cache::remember("tenant:{$claims->tid}", 60, fn () => Tenant::query()->find($claims->tid)?->getAttributes());
        $tenant = $attributes === null ? null : (new Tenant)->newFromBuilder($attributes);
        if ($tenant === null || ! $tenant->isActive()) {
            return null;
        }

        $this->tenancy->initialize($tenant);
        // Set when this session began on a phone that confirmed the profile's number.
        $request->attributes->set('phone_verified', (bool) ($claims->pv ?? false));
        // "app" for the installed phone app, "web" for the website (or the phone app opened in a browser).
        $request->attributes->set('client', $claims->cl ?? null);
        // "phone" or "computer": the kind of device the session was signed in on.
        $request->attributes->set('device', $claims->dv ?? null);

        return User::query()->active()->find($claims->sub);
    }
}
