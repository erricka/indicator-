<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Schedules that change on a date without rewriting the past:
 * - shift_versions: a shift's sessions and weekday pattern from a date on;
 * - department_shift_history: a unit's default shift from a date on;
 *   (a person's own shift already has dates in employment_history);
 * - shifts.weekdays: sessions per weekday (e.g. Saturday mornings only);
 * - timetables.break_minutes: an unpaid break inside a session.
 * Existing shifts and units get an opening entry, so past reports stay as they were.
 */
return new class extends Migration
{
    private const SINCE = '2000-01-01';

    public function up(): void
    {
        Schema::table('timetables', function (Blueprint $table) {
            $table->unsignedSmallInteger('break_minutes')->default(0)->after('end_time');
        });
        Schema::table('shifts', function (Blueprint $table) {
            $table->jsonb('weekdays')->nullable()->after('is_default');
        });
        Schema::create('shift_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shift_id')->constrained()->cascadeOnDelete();
            $table->date('effective_from');
            $table->jsonb('timetable_ids');
            $table->jsonb('weekdays')->nullable();
            $table->string('reason')->nullable();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['shift_id', 'effective_from']);
        });
        Schema::create('department_shift_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('department_id')->constrained()->cascadeOnDelete();
            $table->foreignId('shift_id')->nullable()->constrained()->nullOnDelete();
            $table->date('effective_from');
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['department_id', 'effective_from']);
        });

        foreach (DB::table('shifts')->pluck('id') as $shiftId) {
            $ids = DB::table('shift_timetable')->join('timetables', 'timetables.id', '=', 'shift_timetable.timetable_id')
                ->where('shift_id', $shiftId)->orderBy('shift_timetable.position')->orderBy('timetables.start_time')->pluck('timetables.id')->all();
            DB::table('shift_versions')->insert(['shift_id' => $shiftId, 'effective_from' => self::SINCE, 'timetable_ids' => json_encode($ids)]);
        }
        foreach (DB::table('departments')->get(['id', 'default_shift_id']) as $d) {
            DB::table('department_shift_history')->insert(['department_id' => $d->id, 'shift_id' => $d->default_shift_id, 'effective_from' => self::SINCE]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('department_shift_history');
        Schema::dropIfExists('shift_versions');
        Schema::table('shifts', fn (Blueprint $table) => $table->dropColumn('weekdays'));
        Schema::table('timetables', fn (Blueprint $table) => $table->dropColumn('break_minutes'));
    }
};
