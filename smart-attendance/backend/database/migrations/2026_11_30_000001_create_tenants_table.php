<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name');
            $table->string('code', 40)->unique();
            $table->string('database', 63)->unique();
            $table->string('status', 20)->default('provisioning')->index();
            $table->string('timezone', 64)->default('Asia/Phnom_Penh');
            $table->string('country_code', 2)->default('KH');
            $table->string('contact_name')->nullable();
            $table->string('contact_email')->nullable();
            $table->string('plan', 40)->nullable();
            $table->unsignedInteger('max_employees')->nullable();
            $table->unsignedSmallInteger('max_admins')->default(3);
            $table->date('expires_at')->nullable();
            $table->jsonb('settings')->default('{}');
            $table->timestamps();
        });

        Schema::create('super_admins', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('password');
            $table->timestamp('last_login_at')->nullable();
            $table->timestamps();
        });

        Schema::create('refresh_tokens', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('user_id')->index();
            $table->char('token_hash', 64)->unique();
            $table->uuid('family_id')->index();
            $table->timestamp('expires_at');
            $table->timestamp('revoked_at')->nullable();
            $table->string('client', 20)->nullable();
            $table->string('ip', 45)->nullable();
            $table->string('user_agent')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('refresh_tokens');
        Schema::dropIfExists('super_admins');
        Schema::dropIfExists('tenants');
    }
};
