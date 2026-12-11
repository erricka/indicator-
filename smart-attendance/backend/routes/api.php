<?php

use App\Http\Controllers\Api\V1\AppUpdateController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\Central\MonitoringController;
use App\Http\Controllers\Api\V1\Central\PlatformAuditLogController;
use App\Http\Controllers\Api\V1\Central\PlatformUserController;
use App\Http\Controllers\Api\V1\Central\TenantAdminController;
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

        // Owner portal. Each route names the permission it needs; sub-admins only reach the
        // companies they look after, and only owners manage the portal's users.
        Route::prefix('central')->name('central.')->middleware('super.admin')->group(function () {
            Route::get('tenants', [TenantController::class, 'index'])->middleware('platform.can:tenants.view')->name('tenants.index');
            Route::post('tenants', [TenantController::class, 'store'])->middleware('platform.can:tenants.create')->name('tenants.store');
            Route::get('tenants/{tenant}', [TenantController::class, 'show'])->middleware('platform.can:tenants.view')->name('tenants.show');
            Route::match(['put', 'patch'], 'tenants/{tenant}', [TenantController::class, 'update'])->middleware('platform.can:tenants.update')->name('tenants.update');
            Route::post('tenants/{tenant}/suspend', [TenantController::class, 'suspend'])->middleware('platform.can:tenants.update')->name('tenants.suspend');
            Route::post('tenants/{tenant}/activate', [TenantController::class, 'activate'])->middleware('platform.can:tenants.update')->name('tenants.activate');
            Route::middleware('platform.can:tenants.update')->group(function () {
                Route::get('tenants/{tenant}/people', [TenantAdminController::class, 'people'])->name('tenants.people');
                Route::post('tenants/{tenant}/admins', [TenantAdminController::class, 'store'])->name('tenants.admins.store');
                Route::patch('tenants/{tenant}/admins/{admin}', [TenantAdminController::class, 'update'])->name('tenants.admins.update');
            });
            Route::post('tenants/{tenant}/reset-admin-password', [TenantController::class, 'resetAdminPassword'])->middleware('platform.can:tenants.admin_passwords')->name('tenants.reset-admin-password');
            Route::post('tenants/{tenant}/reset-data', [TenantController::class, 'resetData'])->middleware(['platform.can:tenants.reset_data', 'throttle:5,1'])->name('tenants.reset-data');
            Route::get('audit-log', [PlatformAuditLogController::class, 'index'])->middleware('platform.can:audit.view')->name('audit-log');
            Route::get('monitoring', [MonitoringController::class, 'index'])->middleware('platform.can:monitoring.view')->name('monitoring');

            Route::middleware('platform.can:users.manage')->group(function () {
                Route::get('users', [PlatformUserController::class, 'index'])->name('users.index');
                Route::post('users', [PlatformUserController::class, 'store'])->name('users.store');
                Route::patch('users/{platformUser}', [PlatformUserController::class, 'update'])->name('users.update');
                Route::post('users/{platformUser}/reset-password', [PlatformUserController::class, 'resetPassword'])->name('users.reset-password');
            });
        });

        Route::middleware('tenant.user')->group(base_path('routes/tenant.php'));
    });
});
