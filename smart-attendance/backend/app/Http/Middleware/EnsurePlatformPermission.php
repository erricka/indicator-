<?php

namespace App\Http\Middleware;

use App\Enums\PlatformPermission;
use App\Models\SuperAdmin;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Owner portal routes: the person needs one of the given permissions
 * (e.g. `platform.can:tenants.create`). Checked on the server for every request.
 */
class EnsurePlatformPermission
{
    public function handle(Request $request, Closure $next, string ...$permissions): Response
    {
        $user = $request->user();
        $allowed = $user instanceof SuperAdmin && $user->isActive()
            && collect($permissions)->contains(fn (string $p) => $user->hasPlatformPermission(PlatformPermission::from($p)));
        abort_unless($allowed, Response::HTTP_FORBIDDEN, __('You do not have permission to do this.'));

        return $next($request);
    }
}
