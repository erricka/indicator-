<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Job history: one row per period of a person's unit, position, role, shift
 * and status. Unit and shift names are copied so history survives renames and
 * deletions. The open row (effective_to null) matches the person today.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employment_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->restrictOnDelete();
            $table->foreignId('department_id')->nullable()->constrained()->nullOnDelete();
            $table->string('department_name')->nullable();
            $table->string('position')->nullable();
            $table->string('role', 20);
            $table->foreignId('shift_id')->nullable()->constrained()->nullOnDelete();
            $table->string('shift_name')->nullable();
            $table->string('status', 20);
            $table->date('effective_from');
            $table->date('effective_to')->nullable();
            $table->string('reason')->nullable();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->index(['user_id', 'effective_from']);
        });

        // Everyone already employed starts with one open row describing them today.
        DB::statement('insert into employment_history (user_id, department_id, department_name, position, role, shift_id, shift_name, status, effective_from, created_at)
            select u.id, u.department_id, d.name, u.position, u.role, u.shift_id, s.name, u.status, coalesce(u.hire_date, u.created_at::date, current_date), now()
            from users u left join departments d on d.id = u.department_id left join shifts s on s.id = u.shift_id
            where u.deleted_at is null order by u.id');
    }

    public function down(): void
    {
        Schema::dropIfExists('employment_history');
    }
};
