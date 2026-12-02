<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Default Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default filesystem disk that should be used
    | by the framework. The "local" disk, as well as a variety of cloud
    | based disks are available to your application for file storage.
    |
    */

    'default' => env('FILESYSTEM_DISK', 'local'),

    /*
    |--------------------------------------------------------------------------
    | Where uploads and exports are kept
    |--------------------------------------------------------------------------
    |
    | "files" holds private files (selfies, leave and missed-punch attachments,
    | report exports): only ever handed out through short-lived signed links.
    | "public_files" holds profile photos, readable by anyone with the address.
    | In Docker both point at MinIO (FILES_DISK=minio, PUBLIC_FILES_DISK=minio-public)
    | and apps upload straight to it with a signed PUT link from POST /uploads.
    |
    */

    'files' => env('FILES_DISK', 'local'),

    'public_files' => env('PUBLIC_FILES_DISK', 'public'),

    /*
    |--------------------------------------------------------------------------
    | Filesystem Disks
    |--------------------------------------------------------------------------
    |
    | Below you may configure as many filesystem disks as necessary, and you
    | may even configure multiple disks for the same driver. Examples for
    | most supported storage drivers are configured here for reference.
    |
    | Supported drivers: "local", "ftp", "sftp", "s3"
    |
    */

    'disks' => [

        'local' => [
            'driver' => 'local',
            'root' => storage_path('app/private'),
            'serve' => true,
            'throw' => false,
            'report' => false,
        ],

        'public' => [
            'driver' => 'local',
            'root' => storage_path('app/public'),
            'url' => rtrim(env('APP_URL', 'http://localhost'), '/').'/storage',
            'visibility' => 'public',
            'throw' => false,
            'report' => false,
        ],

        's3' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('AWS_BUCKET'),
            'url' => env('AWS_URL'),
            'endpoint' => env('AWS_ENDPOINT'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', false),
            'throw' => false,
            'report' => false,
        ],

        // MinIO (S3 API). The API talks to it on the internal network (AWS_ENDPOINT);
        // signed links are rewritten to the public address (MINIO_PUBLIC_URL), where the
        // web container's nginx passes them on to MinIO unchanged.
        'minio' => [
            'driver' => 's3',
            'key' => env('MINIO_ACCESS_KEY', env('AWS_ACCESS_KEY_ID')),
            'secret' => env('MINIO_SECRET_KEY', env('AWS_SECRET_ACCESS_KEY')),
            'region' => env('MINIO_REGION', 'us-east-1'),
            'bucket' => env('MINIO_BUCKET', 'khcolo-atten'),
            'endpoint' => env('MINIO_ENDPOINT', 'http://minio:9000'),
            'use_path_style_endpoint' => true,
            'temporary_url' => env('MINIO_PUBLIC_URL', env('APP_URL')),
            'root' => 'private',
            'visibility' => 'private',
            'throw' => true,
            'report' => true,
        ],

        'minio-public' => [
            'driver' => 's3',
            'key' => env('MINIO_ACCESS_KEY', env('AWS_ACCESS_KEY_ID')),
            'secret' => env('MINIO_SECRET_KEY', env('AWS_SECRET_ACCESS_KEY')),
            'region' => env('MINIO_REGION', 'us-east-1'),
            'bucket' => env('MINIO_BUCKET', 'khcolo-atten'),
            'endpoint' => env('MINIO_ENDPOINT', 'http://minio:9000'),
            'use_path_style_endpoint' => true,
            'temporary_url' => env('MINIO_PUBLIC_URL', env('APP_URL')),
            // Anonymous read is allowed on the public/ prefix only (set by the minio-init container).
            // No "/public" here: the driver adds the disk's root to every address itself.
            'url' => rtrim((string) env('MINIO_PUBLIC_URL', env('APP_URL', 'http://localhost')), '/').'/'.env('MINIO_BUCKET', 'khcolo-atten'),
            'root' => 'public',
            'throw' => true,
            'report' => true,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Symbolic Links
    |--------------------------------------------------------------------------
    |
    | Here you may configure the symbolic links that will be created when the
    | `storage:link` Artisan command is executed. The array keys should be
    | the locations of the links and the values should be their targets.
    |
    */

    'links' => [
        public_path('storage') => storage_path('app/public'),
    ],

];
