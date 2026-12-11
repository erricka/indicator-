<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Working time: timetables (e.g. Morning 08:00–12:00), shifts made of
 * timetables, public holidays, per-person schedule changes and check-in sites.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('timetables', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->time('start_time');
            $table->time('end_time');
            $table->unsignedSmallInteger('checkin_opens_before')->default(60);
            $table->unsignedSmallInteger('late_grace_minutes')->default(10);
            $table->unsignedSmallInteger('checkout_closes_after')->default(240);
            $table->boolean('require_checkout')->default(true);
            $table->timestamps();
        });

        Schema::create('shifts', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('color', 9)->default('#2563EB');
            $table->boolean('is_default')->default(false);
            $table->timestamps();
        });

        Schema::create('shift_timetable', function (Blueprint $table) {
            $table->foreignId('shift_id')->constrained()->cascadeOnDelete();
            $table->foreignId('timetable_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position')->default(0);
            $table->primary(['shift_id', 'timetable_id']);
        });

        Schema::table('users', function (Blueprint $table) {
            $table->foreign('shift_id')->references('id')->on('shifts')->nullOnDelete();
        });
        Schema::table('departments', function (Blueprint $table) {
            $table->foreign('default_shift_id')->references('id')->on('shifts')->nullOnDelete();
        });

        Schema::create('holidays', function (Blueprint $table) {
            $table->id();
            $table->date('date')->index();
            $table->string('name');
            $table->string('local_name')->nullable();
            $table->string('type', 20)->default('public');
            $table->string('source', 20)->default('manual');
            $table->timestamps();
            $table->unique(['date', 'name']);
        });

        Schema::create('schedule_overrides', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('department_id')->nullable()->constrained()->cascadeOnDelete();
            $table->date('start_date');
            $table->date('end_date');
            $table->string('kind', 20);
            $table->foreignId('shift_id')->nullable()->constrained()->nullOnDelete();
            $table->string('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['start_date', 'end_date']);
        });

        Schema::create('locations', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('code', 20)->nullable();
            $table->string('address')->nullable();
            $table->string('kind', 10)->default('circle');
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->unsignedInteger('radius_meters')->default(150);
            $table->jsonb('polygon')->nullable();
            $table->jsonb('ip_ranges')->default('[]');
            $table->string('qr_secret', 64)->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        Schema::create('department_location', function (Blueprint $table) {
            $table->foreignId('department_id')->constrained()->cascadeOnDelete();
            $table->foreignId('location_id')->constrained()->cascadeOnDelete();
            $table->primary(['department_id', 'location_id']);
        });

        Schema::create('location_user', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('location_id')->constrained()->cascadeOnDelete();
            $table->primary(['user_id', 'location_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('location_user');
        Schema::dropIfExists('department_location');
        Schema::dropIfExists('locations');
        Schema::dropIfExists('schedule_overrides');
        Schema::dropIfExists('holidays');
        Schema::table('departments', fn (Blueprint $table) => $table->dropForeign(['default_shift_id']));
        Schema::table('users', fn (Blueprint $table) => $table->dropForeign(['shift_id']));
        Schema::dropIfExists('shift_timetable');
        Schema::dropIfExists('shifts');
        Schema::dropIfExists('timetables');
    }
};
