<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Leave substitutes: the colleague who covers while someone is away. A
 * request with a substitute waits for them to accept before it goes on.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->foreignId('substitute_id')->nullable()->after('reason')->constrained('users')->nullOnDelete();
            $table->string('substitute_status', 10)->nullable()->after('substitute_id');
            $table->timestamp('substitute_responded_at')->nullable()->after('substitute_status');
            $table->string('substitute_note')->nullable()->after('substitute_responded_at');
        });
    }

    public function down(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropConstrainedForeignId('substitute_id');
            $table->dropColumn(['substitute_status', 'substitute_responded_at', 'substitute_note']);
        });
    }
};
