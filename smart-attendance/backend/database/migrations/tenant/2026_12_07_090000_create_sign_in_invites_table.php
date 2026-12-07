<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The sign-in QR code HR shows a new employee: scanning it in the phone app
 * signs them in without typing anything. One per person, used once.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sign_in_invites', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('nonce', 64);
            $table->timestamp('expires_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sign_in_invites');
    }
};
