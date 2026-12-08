<?php

namespace App\Providers;

use App\Auth\JwtAuthenticator;
use App\Models\SuperAdmin;
use App\Services\AuditTrail;
use App\Services\EmploymentHistory;
use App\Services\Sms\LogGateway;
use App\Services\Sms\SmsGateway;
use App\Services\Sms\PlasGateGateway;
use App\Services\Sms\TwilioGateway;
use App\Services\TenantSettings;
use App\Tenancy\TenantManager;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(TenantManager::class);
        $this->app->singleton(TenantSettings::class);
        $this->app->singleton(AuditTrail::class);
        $this->app->singleton(EmploymentHistory::class);
        $this->app->bind(SmsGateway::class, fn () => match (config('services.sms.driver')) {
            // Until all of its settings are in, texts stay off (sign-in skips the phone check).
            'plasgate' => filled(config('services.sms.plasgate.private_key')) && filled(config('services.sms.plasgate.secret')) && filled(config('services.sms.plasgate.sender'))
                ? new PlasGateGateway(
                    (string) config('services.sms.plasgate.url'), (string) config('services.sms.plasgate.private_key'),
                    (string) config('services.sms.plasgate.secret'), (string) config('services.sms.plasgate.sender'),
                )
                : null,
            'twilio' => new TwilioGateway(
                (string) config('services.sms.twilio.sid'), (string) config('services.sms.twilio.token'),
                config('services.sms.twilio.from'), config('services.sms.twilio.messaging_service'),
            ),
            'log' => new LogGateway,
            default => null,
        });
    }

    public function boot(): void
    {
        // Owner portal users in /central/users/{platformUser}.
        Route::model('platformUser', SuperAdmin::class);
        Auth::viaRequest('jwt', fn (Request $request) => $this->app->make(JwtAuthenticator::class)->authenticate($request));

        // The phone number and code steps of signing in: per sign-in, so staff signing in
        // together from one office network do not hold each other up.
        RateLimiter::for('phone-check', fn (Request $request) => [
            Limit::perMinute(10)->by('phone-check:'.hash('sha256', (string) $request->input('challenge'))),
            Limit::perMinute(120)->by('phone-check-ip:'.$request->ip()),
        ]);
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
