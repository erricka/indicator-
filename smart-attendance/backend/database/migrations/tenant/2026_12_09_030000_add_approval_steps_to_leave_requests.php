<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Leave approval routes (head only, head then HR, HR only): the route a request
 * follows, the step it is waiting on, and the head's approval when HR decides last.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->string('approval_route', 20)->default('head')->after('approver_id');
            $table->string('stage', 10)->nullable()->after('approval_route');
            $table->foreignId('head_approved_by')->nullable()->after('stage')->constrained('users')->nullOnDelete();
            $table->timestamp('head_approved_at')->nullable()->after('head_approved_by');
            $table->string('head_note')->nullable()->after('head_approved_at');
        });
    }

    public function down(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropConstrainedForeignId('head_approved_by');
            $table->dropColumn(['approval_route', 'stage', 'head_approved_at', 'head_note']);
        });
    }
};
