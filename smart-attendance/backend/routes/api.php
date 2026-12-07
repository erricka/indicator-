<?php

use App\Http\Controllers\Api\V1\AppUpdateController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\Central\MonitoringController;
use App\Http\Controllers\Api\V1\Central\PlatformAuditLogController;
use App\Http\Controllers\Api\V1\Central\TenantController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| KHCOLO Atten API v1
|--------------------------------------------------------------------------
| Public: OAuth2 token endpoint and JWKS. Central: super admin (tenants).
| Tenant: everything else; the company database is selected from the JWT.
*/

Route::prefix('v1')->name('v1.')->group(function () {
    Route::post('auth/token', [AuthController::class, 'token'])->middleware('throttle:auth')->name('auth.token');
    Route::post('auth/logout', [AuthController::class, 'logout'])->name('auth.logout');
    Route::post('auth/password/forgot', [AuthController::class, 'forgotPassword'])->middleware('throttle:password-reset')->name('auth.password.forgot');
    Route::post('auth/password/reset', [AuthController::class, 'resetPassword'])->middleware('throttle:password-reset')->name('auth.password.reset');
    Route::post('auth/phone/number', [AuthController::class, 'confirmPhoneNumber'])->middleware('throttle:phone-check')->name('auth.phone.number');
    Route::post('auth/phone/verify', [AuthController::class, 'verifyPhone'])->middleware('throttle:phone-check')->name('auth.phone.verify');
    // The phone app's automatic updates (no sign-in: the app checks before anyone signs in).
    Route::get('app/update', [AppUpdateController::class, 'manifest'])->name('app.update');
    Route::get('app/latest', [AppUpdateController::class, 'latest'])->name('app.latest');
    Route::post('auth/phone/resend', [AuthController::class, 'resendPhoneCode'])->middleware('throttle:phone-check')->name('auth.phone.resend');

    Route::middleware(['auth:api', 'throttle:api'])->group(function () {
        Route::get('me', [AuthController::class, 'me'])->name('me');
        Route::post('me/password', [AuthController::class, 'changePassword'])->name('me.password');
        Route::patch('me', [AuthController::class, 'updateMe'])->name('me.update');
        Route::post('me/photo', [AuthController::class, 'updatePhoto'])->name('me.photo');
        Route::delete('me/photo', [AuthController::class, 'deletePhoto'])->name('me.photo.delete');

        Route::prefix('central')->name('central.')->middleware('super.admin')->group(function () {
            Route::apiResource('tenants', TenantController::class)->except('destroy');
            Route::post('tenants/{tenant}/suspend', [TenantController::class, 'suspend'])->name('tenants.suspend');
            Route::post('tenants/{tenant}/activate', [TenantController::class, 'activate'])->name('tenants.activate');
            Route::post('tenants/{tenant}/reset-admin-password', [TenantController::class, 'resetAdminPassword'])->name('tenants.reset-admin-password');
            Route::post('tenants/{tenant}/reset-data', [TenantController::class, 'resetData'])->middleware('throttle:5,1')->name('tenants.reset-data');
            Route::get('audit-log', [PlatformAuditLogController::class, 'index'])->name('audit-log');
            Route::get('monitoring', [MonitoringController::class, 'index'])->name('monitoring');
        });

        Route::middleware('tenant.user')->group(base_path('routes/tenant.php'));
    });
});
