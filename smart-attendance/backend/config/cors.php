<?php

/*
 * Cross-origin rules for the API. Tokens travel in the Authorization header, not
 * cookies, but production should still name the web app's origin(s) instead of
 * allowing every site: set CORS_ALLOWED_ORIGINS="https://hr.example.com".
 * Native apps do not use CORS. With nothing set, every origin is allowed
 * (local development).
 */
return [
    'paths' => ['api/*', '.well-known/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => array_values(array_filter(array_map('trim', explode(',', (string) env('CORS_ALLOWED_ORIGINS', '*'))))),
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['*'],
    'exposed_headers' => ['Content-Disposition'],
    'max_age' => 600,
    'supports_credentials' => false,
];
