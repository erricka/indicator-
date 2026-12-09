<?php

return [
    /*
     * Each company's database is named <prefix><code>, e.g. tenant_acme.
     */
    'database_prefix' => env('TENANT_DB_PREFIX', 'tenant_'),

    /*
     * Optional already-migrated Postgres database to clone new tenants from
     * (CREATE DATABASE … TEMPLATE …). Much faster; migrations still run after.
     */
    'template_database' => env('TENANT_DB_TEMPLATE'),

    /*
     * Admin accounts created for every new company, and the default cap on
     * admins per company (super admins can raise it per company).
     */
    'default_admin_count' => 3,

    /*
     * Defaults applied to a new company. Admins can change all of them later.
     */
    'defaults' => [
        'weekend_days' => [0, 6],
        // Working days with the morning only (e.g. Saturday 08:00–12:00); 0 = Sunday … 6 = Saturday.
        'half_days' => [],
        'afternoon_days' => [],
        'checkin_verification' => 'gps_or_ip',
        'max_gps_accuracy_meters' => 50,
        'leave_reset_basis' => 'calendar_year',
        // Who approves leave: head, head_then_hr or hr (HR = the company's admins).
        'leave_approval' => 'head',
        'require_selfie' => false,
        'allowed_modes' => ['office', 'remote', 'field'],
        // Add public holidays every year (this year if missing, next year from November).
        'holidays_auto_import' => true,
        'holidays_imported_years' => [],
        // Which Telegram alerts are sent once a bot token and chat ID are saved.
        'telegram_events' => ['punch', 'request'],
    ],
];
