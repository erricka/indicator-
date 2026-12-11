<?php

namespace App\Http\Middleware;

use App\Enums\Permission;
use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * `permission:a,b` — the user's role must grant at least one of the listed permissions.
 */
class EnsurePermission
{
    public function handle(Request $request, Closure $next, string ...$permissions): Response
    {
        $user = $request->user();
        $allowed = $user instanceof User && collect($permissions)
            ->contains(fn (string $p) => $user->hasPermission(Permission::from($p)));

        abort_unless($allowed, Response::HTTP_FORBIDDEN, 'You do not have permission to do this.');

        return $next($request);
    }
}
