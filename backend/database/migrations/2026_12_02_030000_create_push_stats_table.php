<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Push notifications per company per day, for the platform owner's monitoring:
 * delivered to Expo, refused, and device tokens reported gone.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('push_stats', function (Blueprint $table) {
            $table->uuid('tenant_id');
            $table->date('date');
            $table->unsignedInteger('sent')->default(0);
            $table->unsignedInteger('failed')->default(0);
            $table->unsignedInteger('gone')->default(0);
            $table->primary(['tenant_id', 'date']);
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('push_stats');
    }
};
