<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Punches (clock in / out) with their GPS, IP and selfie evidence, the audit
 * trail of manual edits, missed-attendance requests and overtime requests.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_punches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('work_date');
            $table->foreignId('timetable_id')->nullable()->constrained()->nullOnDelete();
            $table->string('type', 3);
            $table->timestamp('punched_at');
            $table->string('status', 20)->default('normal');
            $table->integer('offset_minutes')->default(0);
            $table->string('mode', 10)->default('office');
            $table->string('source', 12)->default('app');
            $table->string('verified_by', 12)->nullable();
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->decimal('accuracy', 8, 2)->nullable();
            $table->boolean('mocked')->default(false);
            $table->string('ip', 45)->nullable();
            $table->string('device')->nullable();
            $table->foreignId('location_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedInteger('distance_meters')->nullable();
            $table->string('selfie_path')->nullable();
            $table->string('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['user_id', 'work_date', 'timetable_id', 'type']);
            $table->index(['work_date', 'user_id']);
        });

        Schema::create('attendance_audits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('punch_id')->nullable()->constrained('attendance_punches')->nullOnDelete();
            $table->foreignId('employee_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 20);
            $table->jsonb('before')->nullable();
            $table->jsonb('after')->nullable();
            $table->string('reason')->nullable();
            $table->timestamps();
        });

        Schema::create('correction_types', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('code', 40)->unique();
            $table->boolean('requires_attachment')->default(false);
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        Schema::create('attendance_corrections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('work_date');
            $table->foreignId('timetable_id')->nullable()->constrained()->nullOnDelete();
            $table->string('punch_type', 3);
            $table->time('requested_time');
            $table->foreignId('correction_type_id')->nullable()->constrained()->nullOnDelete();
            $table->text('reason');
            $table->string('attachment_path')->nullable();
            $table->string('status', 12)->default('pending')->index();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->string('response_note')->nullable();
            $table->foreignId('punch_id')->nullable()->constrained('attendance_punches')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('overtime_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('work_date');
            $table->time('start_time');
            $table->time('end_time');
            $table->unsignedInteger('minutes');
            $table->text('reason');
            $table->string('status', 12)->default('pending')->index();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->string('response_note')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('overtime_requests');
        Schema::dropIfExists('attendance_corrections');
        Schema::dropIfExists('correction_types');
        Schema::dropIfExists('attendance_audits');
        Schema::dropIfExists('attendance_punches');
    }
};
