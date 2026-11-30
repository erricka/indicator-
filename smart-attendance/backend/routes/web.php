<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

/*
 * Public signing keys for single sign-on: other company systems verify our
 * access tokens with these (RFC 7517).
 */
Route::get('/.well-known/jwks.json', [\App\Http\Controllers\Api\V1\AuthController::class, 'jwks'])->name('jwks');
