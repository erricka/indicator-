<?php

namespace App\Http\Middleware;

use App\Models\SuperAdmin;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Platform routes: only super admins may manage tenants.
 */
class EnsureSuperAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        abort_unless($user instanceof SuperAdmin && $user->isActive(), Response::HTTP_FORBIDDEN, 'Super admin only.');

        return $next($request);
    }
}
