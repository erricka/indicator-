<?php

use App\Http\Middleware\EnsurePermission;
use App\Http\Middleware\EnsurePlatformPermission;
use App\Http\Middleware\EnsureSuperAdmin;
use App\Http\Middleware\EnsureTenantUser;
use App\Http\Middleware\SetLocale;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'tenant.user' => EnsureTenantUser::class,
            'super.admin' => EnsureSuperAdmin::class,
            'permission' => EnsurePermission::class,
            'platform.can' => EnsurePlatformPermission::class,
        ]);
        $middleware->api(prepend: [SetLocale::class]);
        // There is no sign-in page on the server: a signed-out API call gets a plain 401.
        $middleware->redirectGuestsTo(fn (Request $request) => $request->is('api/*') ? null : '/');
        // Office-IP check-in relies on the client IP, so only trust X-Forwarded-For
        // from the load balancer named in TRUSTED_PROXIES (a real environment variable).
        $trustedProxies = env('TRUSTED_PROXIES');
        if (is_string($trustedProxies) && $trustedProxies !== '') {
            $middleware->trustProxies(at: $trustedProxies === '*' ? '*' : array_map('trim', explode(',', $trustedProxies)));
        }
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
