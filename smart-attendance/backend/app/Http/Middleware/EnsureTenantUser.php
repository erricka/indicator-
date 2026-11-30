<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Company routes: the caller must be signed in as a user of a company.
 */
class EnsureTenantUser
{
    public function handle(Request $request, Closure $next): Response
    {
        abort_unless($request->user() instanceof User, Response::HTTP_FORBIDDEN, 'This endpoint is for company accounts.');

        return $next($request);
    }
}
