<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'fcm' => [
        'project_id' => env('FCM_PROJECT_ID'),
        'credentials' => env('GOOGLE_APPLICATION_CREDENTIALS'),
        // Browsers (the website and the phone app's web version): the Firebase web
        // app's public settings and its Web Push public key, from the Firebase console.
        'web' => [
            'api_key' => env('FIREBASE_WEB_API_KEY'),
            'app_id' => env('FIREBASE_WEB_APP_ID'),
            'sender_id' => env('FIREBASE_MESSAGING_SENDER_ID'),
            'vapid_key' => env('FIREBASE_VAPID_KEY'),
        ],
    ],

    // The phone app's automatic updates: built into public/updates on each deploy.
    'app_updates' => [
        'path' => env('APP_UPDATES_PATH', public_path('updates')),
        // Where people download a new install when the app's native parts change.
        'android_url' => env('ANDROID_APP_URL'),
    ],

    'expo' => [
        // Optional: required only if "enhanced push security" is on in the Expo project.
        'access_token' => env('EXPO_ACCESS_TOKEN'),
    ],

    // Text messages (sign-in codes). SMS_DRIVER: plasgate, twilio, or log for local testing.
    'sms' => [
        'driver' => env('SMS_DRIVER'),
        'default_country_code' => env('SMS_DEFAULT_COUNTRY_CODE', '855'),
        'plasgate' => [
            'url' => env('PLASGATE_URL', 'https://cloudapi.plasgate.com/rest/send'),
            'private_key' => env('PLASGATE_PRIVATE_KEY'),
            'secret' => env('PLASGATE_SECRET'),
            'sender' => env('PLASGATE_SENDER'),
        ],
        'twilio' => [
            'sid' => env('TWILIO_ACCOUNT_SID'),
            'token' => env('TWILIO_AUTH_TOKEN'),
            'from' => env('TWILIO_FROM'),
            'messaging_service' => env('TWILIO_MESSAGING_SERVICE_SID'),
        ],
    ],

    // The phone app's first sign-in on a phone must receive a text on the
    // profile's number. Works only once SMS_DRIVER is set.
    'phone_check' => [
        // Off: nobody gets a texted code at sign-in (staff sign in with their supervisor's QR
        // code, others with their password). PHONE_CHECK=true turns the code back on for phones.
        'enabled' => (bool) env('PHONE_CHECK', false),
        'skip_companies' => env('PHONE_CHECK_SKIP_COMPANIES', ''),
    ],

];
