<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Keys the platform must keep across restarts, stored encrypted with APP_KEY:
 * the token-signing key pair lives here as well as on disk, so hosts without a
 * persistent disk (or a restored server) keep signing with the same key.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('platform_keys', function (Blueprint $table) {
            $table->string('name')->primary();
            $table->text('value');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('platform_keys');
    }
};
