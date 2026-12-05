<?php

namespace App\Providers;

use App\Auth\JwtAuthenticator;
use App\Services\AuditTrail;
use App\Services\EmploymentHistory;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(TenantManager::class);
        $this->app->singleton(TenantSettings::class);
        $this->app->singleton(AuditTrail::class);
        $this->app->singleton(EmploymentHistory::class);
    }

    public function boot(): void
    {
        Auth::viaRequest('jwt', fn (Request $request) => $this->app->make(JwtAuthenticator::class)->authenticate($request));

        RateLimiter::for('auth', fn (Request $request) => [
            Limit::perMinute(10)->by('auth:'.$request->ip().'|'.mb_strtolower((string) $request->input('username'))),
            Limit::perMinute(60)->by('auth-ip:'.$request->ip()),
        ]);

        // Asking for a code and trying one are counted apart; a code itself stops after five wrong tries.
        RateLimiter::for('password-reset', fn (Request $request) => [
            Limit::perMinute($request->routeIs('*.forgot') ? 5 : 10)
                ->by('pw:'.$request->path().'|'.$request->ip().'|'.mb_strtolower((string) $request->input('company')).'|'.mb_strtolower((string) $request->input('username'))),
            Limit::perMinute(30)->by('pw-ip:'.$request->ip()),
        ]);

        RateLimiter::for('api', fn (Request $request) => Limit::perMinute(240)->by($request->user()?->getAuthIdentifier() ?? $request->ip()));
    }
}
