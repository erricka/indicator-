<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Answers in the language the app asks for (`Accept-Language: km` or `en`).
 */
class SetLocale
{
    /** @var list<string> */
    public const SUPPORTED = ['en', 'km'];

    public function handle(Request $request, Closure $next): Response
    {
        $locale = $request->getPreferredLanguage(self::SUPPORTED) ?? 'en';
        app()->setLocale(str_starts_with($locale, 'km') ? 'km' : 'en');

        return $next($request);
    }
}
