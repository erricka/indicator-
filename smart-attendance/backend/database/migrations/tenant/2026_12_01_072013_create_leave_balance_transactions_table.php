<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Leave as a ledger: every change to a balance is a row (yearly grant, approved
 * leave, returned leave, adjustments), and the balance's entitled / used days
 * always equal the sums of its rows. Rows are only ever added.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leave_balance_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('leave_balance_id')->constrained()->restrictOnDelete();
            $table->foreignId('user_id')->constrained()->restrictOnDelete();
            $table->foreignId('leave_type_id')->constrained()->restrictOnDelete();
            // grant, adjustment, policy (leave type changed), use, return, opening, opening_use
            $table->string('kind', 20);
            // Effect on what is left: + adds days, - takes them.
            $table->decimal('days', 6, 2);
            $table->foreignId('leave_request_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reason')->nullable();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->index(['leave_balance_id', 'id']);
        });

        // Balances that existed before the ledger start with an opening entry,
        // plus one for the days already used, so the sums match from day one.
        DB::statement("insert into leave_balance_transactions (leave_balance_id, user_id, leave_type_id, kind, days, created_at)
            select id, user_id, leave_type_id, 'opening', entitled_days, now() from leave_balances order by id");
        DB::statement("insert into leave_balance_transactions (leave_balance_id, user_id, leave_type_id, kind, days, created_at)
            select id, user_id, leave_type_id, 'opening_use', -used_days, now() from leave_balances where used_days > 0 order by id");
    }

    public function down(): void
    {
        Schema::dropIfExists('leave_balance_transactions');
    }
};
