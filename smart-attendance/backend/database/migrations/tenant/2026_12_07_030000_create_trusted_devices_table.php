<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Phones that confirmed the number on a person's profile by receiving the
 * sign-in text. Sessions started on such a phone remember which one it was.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('trusted_devices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->char('device_hash', 64);
            $table->string('platform', 20)->nullable();
            $table->string('phone', 40);
            $table->timestamp('verified_at');
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'device_hash']);
        });

        Schema::table('refresh_tokens', function (Blueprint $table) {
            $table->char('device_hash', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('refresh_tokens', function (Blueprint $table) {
            $table->dropColumn('device_hash');
        });
        Schema::dropIfExists('trusted_devices');
    }
};
